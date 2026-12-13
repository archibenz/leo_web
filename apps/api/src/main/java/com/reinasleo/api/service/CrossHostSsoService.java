package com.reinasleo.api.service;

import com.github.benmanes.caffeine.cache.*;
import com.reinasleo.api.client.CrossHostSsoClient;
import com.reinasleo.api.model.*;
import com.reinasleo.api.repository.*;
import com.reinasleo.api.security.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.time.*;
import java.security.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

@Service
public class CrossHostSsoService {
    private final CrossHostSsoCrypto crypto;
    private final TelegramAuthTokenRepository tokens;
    private final TelegramIdentityService identities;
    private final TelegramIdentityStore identityStore;
    private final UserRepository users;
    private final CrossHostSsoClient peer;
    private final Cache<String,CrossHostSsoCrypto.Identity> cache=Caffeine.newBuilder().maximumSize(1000).expireAfterWrite(Duration.ofSeconds(60)).build();
    public CrossHostSsoService(CrossHostSsoCrypto crypto,TelegramAuthTokenRepository tokens,TelegramIdentityService identities,TelegramIdentityStore identityStore,UserRepository users,CrossHostSsoClient peer){
        this.crypto=crypto;this.tokens=tokens;this.identities=identities;this.identityStore=identityStore;this.users=users;this.peer=peer;
    }
    @Transactional
    public String authorize(SiteSessionClaims.Session session,String nativeCookie,String state,String pkce){
        CrossHostSsoCrypto.exact(state);CrossHostSsoCrypto.exact(pkce);
        var proof=identities.analyticsIdentity(session);long now=Instant.now().getEpochSecond();
        var verified=identityStore.identity(session.userId()).orElseThrow(CrossHostSsoService::denied);
        long expiry=Math.min(Math.min(session.expiresAt().getEpochSecond(),verified.validUntil().getEpochSecond()),now+CrossHostSsoCrypto.MAX_SESSION);
        if(expiry<=now)throw denied();
        var user=users.findActiveById(session.userId()).orElseThrow(CrossHostSsoService::denied);
        String tag=crypto.credentialTag(nativeCookie),anchorKey=crypto.anchorKey("analytics",tag);
        tokens.ensureSsoAnchor(anchorKey,proof.telegramId(),user.getId(),Instant.ofEpochSecond(expiry));
        var anchor=lockAnchor(tag);
        if(!user.getId().equals(anchor.getUserId())||anchor.getTelegramId()!=proof.telegramId())throw denied();
        String code=crypto.ticket(tag);String key=crypto.lookup("code","analytics",state,pkce,code);
        var row=new TelegramAuthToken(key,proof.telegramId(),Instant.ofEpochSecond(expiry));row.setUser(user);tokens.save(row);
        return code;
    }
    @Transactional
    public Map<String,Object> exchange(String code,String state,String verifier,String nonce){
        CrossHostSsoCrypto.exact(nonce);String key=crypto.lookup("code","analytics",state,CrossHostSsoCrypto.challenge(verifier),code);
        var anchor=lockAnchor(CrossHostSsoCrypto.ticketTag(code));
        UUID userId=tokens.claimSsoCode(key).orElseThrow(CrossHostSsoService::denied);
        if(!userId.equals(anchor.getUserId()))throw denied();
        var row=tokens.findById(key).orElseThrow(CrossHostSsoService::denied);
        var proof=identities.analyticsIdentity(new SiteSessionClaims.Session(userId,row.getExpiresAt()));
        if(proof.telegramId()!=row.getTelegramId()||row.getExpiresAt().getEpochSecond()>Instant.now().getEpochSecond()+CrossHostSsoCrypto.MAX_SESSION)throw denied();
        String handle=crypto.ticket(CrossHostSsoCrypto.ticketTag(code));String handleKey=crypto.lookup("handle","analytics",state,"-",handle);
        var handleRow=new TelegramAuthToken(handleKey,proof.telegramId(),row.getExpiresAt());handleRow.setUser(users.findActiveById(userId).orElseThrow(CrossHostSsoService::denied));handleRow.markUsed();tokens.save(handleRow);
        var result=message(userId,proof.telegramId(),row.getExpiresAt(),proof.expiresAt(),nonce);result.put("handle",handle);return result;
    }
    @Transactional(readOnly=true)
    public Map<String,Object> inspect(String handle,String state,String nonce){
        Instant assertionEnd=Instant.now().plusSeconds(60);
        CrossHostSsoCrypto.exact(nonce);String key=crypto.lookup("handle","analytics",state,"-",handle);
        var row=tokens.findById(key).orElseThrow(CrossHostSsoService::denied);
        if(!row.isUsed()||row.getUserId()==null||!row.getExpiresAt().isAfter(Instant.now()))throw denied();
        var anchor=tokens.findById(crypto.anchorKey("analytics",CrossHostSsoCrypto.ticketTag(handle))).orElseThrow(CrossHostSsoService::denied);
        if(anchor.isUsed()||!anchor.getExpiresAt().isAfter(Instant.now())||!row.getUserId().equals(anchor.getUserId()))throw denied();
        var proof=identities.analyticsIdentity(new SiteSessionClaims.Session(row.getUserId(),row.getExpiresAt()));
        if(proof.telegramId()!=row.getTelegramId())throw denied();
        return message(row.getUserId(),proof.telegramId(),row.getExpiresAt(),proof.expiresAt().isBefore(assertionEnd)?proof.expiresAt():assertionEnd,nonce);
    }
    private Map<String,Object> message(UUID id,long tg,Instant expiry,Instant assertionExpiry,String nonce){
        long now=Instant.now().getEpochSecond();var result=new HashMap<String,Object>();
        result.put("v",1);result.put("iss",CrossHostSsoCrypto.SITE_ISSUER);result.put("aud","analytics");result.put("nonce",nonce);result.put("subject",id.toString());result.put("tg",tg);result.put("exp",Math.min(Math.min(now+60,expiry.getEpochSecond()),assertionExpiry.getEpochSecond()));result.put("session_exp",expiry.getEpochSecond());return result;
    }
    public record Completion(String cookie,String status,long expiresAt){}
    public Completion complete(String flowCookie,String code,String state,String logoutCookie){
        long now=Instant.now().getEpochSecond();var flow=crypto.unseal("flow",flowCookie,now);CrossHostSsoCrypto.exact(state);CrossHostSsoCrypto.exactTicket(code);
        if(!MessageDigest.isEqual(state.getBytes(StandardCharsets.US_ASCII),((String)flow.get("state")).getBytes(StandardCharsets.US_ASCII)))throw denied();
        if(!MessageDigest.isEqual(CrossHostSsoCrypto.logoutEpoch(logoutCookie).getBytes(StandardCharsets.US_ASCII),((String)flow.get("epoch")).getBytes(StandardCharsets.US_ASCII)))throw denied();
        var identity=peer.call("exchange",Map.of("state",state,"code",code,"verifier",flow.get("verifier")),true);
        String cookie=crypto.seal("bridge",Map.of("state",state,"handle",identity.handle(),"tg",identity.telegramId(),"subject",identity.subject(),"exp",identity.sessionExpiresAt(),"epoch",flow.get("epoch")));
        // This deliberately does NOT create a User, issue a Site JWT, or record consent.
        String status=users.findByTelegramId(identity.telegramId()).isPresent()?"signed_in":"recognized";
        return new Completion(cookie,status,identity.sessionExpiresAt());
    }
    public CrossHostSsoCrypto.Identity bridge(String raw,String logoutCookie){
        long now=Instant.now().getEpochSecond();var cookie=crypto.unseal("bridge",raw,now);String key=digest(raw);
        if(!MessageDigest.isEqual(CrossHostSsoCrypto.logoutEpoch(logoutCookie).getBytes(StandardCharsets.US_ASCII),((String)cookie.get("epoch")).getBytes(StandardCharsets.US_ASCII)))throw denied();
        var cached=cache.getIfPresent(key);if(cached!=null&&cached.expiresAt()>now)return cached;
        cache.invalidate(key);
        // Caffeine get coalesces same-cookie loads; no cache/network grace on refusal.
        return cache.get(key,k->{
            var found=peer.call("inspect",Map.of("handle",cookie.get("handle"),"state",cookie.get("state")),false);
            if(found.telegramId()!=CrossHostSsoCrypto.number(cookie.get("tg"))||!found.subject().equals(cookie.get("subject")))throw denied();
            return new CrossHostSsoCrypto.Identity(found.subject(),found.telegramId(),Math.min(found.expiresAt(),CrossHostSsoCrypto.number(cookie.get("exp"))),CrossHostSsoCrypto.number(cookie.get("exp")),null);
        });
    }
    public Optional<User> user(String raw,String logoutCookie){return users.findByTelegramId(bridge(raw,logoutCookie).telegramId());}
    public String newLogoutGeneration(){return crypto.opaque();}
    private TelegramAuthToken lockAnchor(String tag){
        var row=tokens.lockSsoAnchor(crypto.anchorKey("analytics",tag)).orElseThrow(CrossHostSsoService::denied);
        if(row.isUsed()||!row.getExpiresAt().isAfter(Instant.now()))throw denied();return row;
    }
    @Transactional
    public void revokeIssued(SiteSessionClaims.Session session,String nativeCookie){
        // UPSERT conflicts with the SAME anchor row held by authorize/exchange.
        // Revoked anchor remains until the original session expiry; cleanup
        // cannot delete it while that credential could still mint a handle.
        var user=users.findActiveById(session.userId()).orElseThrow(CrossHostSsoService::denied);
        if(user.getTelegramId()!=null)tokens.revokeSsoAnchor(crypto.anchorKey("analytics",crypto.credentialTag(nativeCookie)),user.getTelegramId(),user.getId(),session.expiresAt());
        tokens.expireSsoHandles(session.userId());
    }
    public static String digest(String value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII)));}catch(NoSuchAlgorithmException e){throw new IllegalStateException();}}
    public static ResponseStatusException denied(){return new ResponseStatusException(HttpStatus.UNAUTHORIZED,"sso_not_available");}
}
