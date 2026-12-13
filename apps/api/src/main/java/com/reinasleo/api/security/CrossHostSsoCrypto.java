package com.reinasleo.api.security;

import com.fasterxml.jackson.core.StreamReadFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/** Fixed two-party keyed namespaces; these cookies are deliberately NOT JWTs. */
@Component
public class CrossHostSsoCrypto {
    public static final String SITE="https://reinasleo.com", ANALYTICS="https://reinas.team";
    public static final String SITE_ISSUER=SITE+"/api/auth/sso";
    public static final String ANALYTICS_ISSUER=ANALYTICS+"/analytics-api/api/v1/auth/sso";
    public static final String SITE_CALLBACK=SITE+"/ru/account/sso";
    public static final String ANALYTICS_CALLBACK=ANALYTICS+"/analytics/login/sso";
    public static final int MAX_SESSION=30*86400, BODY_CAP=16384;
    private static final Base64.Encoder B64=Base64.getUrlEncoder().withoutPadding();
    private static final JsonMapper JSON=JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build();
    private final byte[] secret;
    private final SecureRandom random=new SecureRandom();
    public CrossHostSsoCrypto(@Value("${app.jwt.secret}") String secret) {
        if(secret==null || secret.getBytes(StandardCharsets.UTF_8).length<32 || secret.getBytes(StandardCharsets.UTF_8).length>16384) throw invalid();
        this.secret=secret.getBytes(StandardCharsets.UTF_8);
    }
    public String opaque(){byte[] b=new byte[32];random.nextBytes(b);return B64.encodeToString(b);}
    public static String logoutEpoch(String value){if(value!=null)exact(value);try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((value==null?"":value).getBytes(StandardCharsets.US_ASCII)));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException();}}
    public static String exact(Object value){if(!(value instanceof String s)||!s.matches("[A-Za-z0-9_-]{43}"))throw invalid();return s;}
    public String credentialTag(String credential){if(credential==null||credential.isBlank()||credential.length()>16384)throw invalid();return B64.encodeToString(Arrays.copyOf(mac("reinasleo-sso-credential-v1\n"+credential),16));}
    public static String tag(Object value){if(!(value instanceof String s)||!s.matches("[A-Za-z0-9_-]{22}"))throw invalid();return s;}
    public String ticket(String tag){return tag(tag)+"."+opaque();}
    public static String exactTicket(Object value){if(!(value instanceof String s)||!s.matches("[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}"))throw invalid();return s;}
    public static String ticketTag(String value){return exactTicket(value).substring(0,22);}
    public String anchorKey(String audience,String tag){if(!Set.of("site","analytics").contains(audience))throw invalid();return "sr1_"+B64.encodeToString(mac("reinasleo-sso-revocation-v1\n"+audience+"\n"+tag(tag)));}
    public static String challenge(String verifier){try{return B64.encodeToString(MessageDigest.getInstance("SHA-256").digest(exact(verifier).getBytes(StandardCharsets.US_ASCII)));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException();}}
    private byte[] mac(String text){try{Mac m=Mac.getInstance("HmacSHA256");m.init(new SecretKeySpec(secret,"HmacSHA256"));return m.doFinal(text.getBytes(StandardCharsets.US_ASCII));}catch(java.security.GeneralSecurityException e){throw new IllegalStateException();}}
    public String lookup(String purpose,String audience,String state,String pkce,String raw){
        if(!Set.of("code","handle").contains(purpose)||!Set.of("site","analytics").contains(audience))throw invalid();
        exact(state);exactTicket(raw);if(purpose.equals("code"))exact(pkce);else if(!"-".equals(pkce))throw invalid();
        String issuer=audience.equals("site")?ANALYTICS_ISSUER:SITE_ISSUER;
        String callback=audience.equals("site")?SITE_CALLBACK:ANALYTICS_CALLBACK;
        String text=String.join("\n","reinasleo-sso-v1",purpose,issuer,audience,callback,state,pkce,raw);
        return (purpose.equals("code")?"sc1_":"sh1_")+B64.encodeToString(mac(text));
    }
    public String seal(String purpose,Map<String,Object> value){
        if(!Set.of("flow","bridge").contains(purpose))throw invalid();
        try{byte[] raw=JSON.writeValueAsBytes(value);if(raw.length>3072)throw invalid();String encoded=B64.encodeToString(raw);return encoded+"."+B64.encodeToString(mac("reinasleo-sso-cookie-v1\n"+SITE_ISSUER+"\n"+purpose+"\n"+encoded));}catch(java.io.IOException e){throw invalid();}
    }
    public Map<String,Object> unseal(String purpose,String cookie,long now){
        if(!Set.of("flow","bridge").contains(purpose)||cookie==null||cookie.length()>4096)throw invalid();
        String[] p=cookie.split("\\.",-1);if(p.length!=2||!p[0].matches("[A-Za-z0-9_-]+"))throw invalid();
        byte[] expected=mac("reinasleo-sso-cookie-v1\n"+SITE_ISSUER+"\n"+purpose+"\n"+p[0]);
        try{if(!MessageDigest.isEqual(expected,Base64.getUrlDecoder().decode(p[1])))throw invalid();
            Map<String,Object> value=parse(Base64.getUrlDecoder().decode(p[0]),3072);
            Set<String> keys=purpose.equals("flow")?Set.of("state","verifier","exp","epoch"):Set.of("state","handle","tg","subject","exp","epoch");
            if(!value.keySet().equals(keys))throw invalid();long exp=number(value.get("exp"));
            if(exp<=now||exp>now+(purpose.equals("flow")?120:MAX_SESSION))throw invalid();exact(value.get("state"));
            if(!(value.get("epoch") instanceof String epoch)||!epoch.matches("[a-f0-9]{64}"))throw invalid();
            if(purpose.equals("flow"))exact(value.get("verifier"));else{exactTicket(value.get("handle"));if(number(value.get("tg"))<=0||!(value.get("subject")instanceof String s)||s.isBlank()||s.length()>128)throw invalid();}
            return value;
        }catch(IllegalArgumentException e){throw invalid();}
    }
    @SuppressWarnings("unchecked")
    public static Map<String,Object> parse(byte[] raw,int cap){
        if(raw==null||raw.length==0||raw.length>cap)throw invalid();
        try{var parser=JSON.getFactory().createParser(raw);Object value=JSON.readValue(parser,Object.class);if(parser.nextToken()!=null||!(value instanceof Map<?,?>))throw invalid();return(Map<String,Object>)value;}catch(java.io.IOException e){throw invalid();}
    }
    public static long number(Object v){if(!(v instanceof Integer||v instanceof Long))throw invalid();return((Number)v).longValue();}
    public record Identity(String subject,long telegramId,long expiresAt,long sessionExpiresAt,String handle){}
    public static Identity peer(byte[] raw,String nonce,boolean exchange,long now){
        exact(nonce);var v=parse(raw,BODY_CAP);var keys=new HashSet<>(Set.of("v","iss","aud","nonce","subject","tg","exp","session_exp"));if(exchange)keys.add("handle");
        if(!v.keySet().equals(keys)||number(v.get("v"))!=1||!ANALYTICS_ISSUER.equals(v.get("iss"))||!"site".equals(v.get("aud"))||!nonce.equals(v.get("nonce")))throw invalid();
        long tg=number(v.get("tg")),exp=number(v.get("exp")),session=number(v.get("session_exp"));
        if(tg<=0||!Long.toString(tg).equals(v.get("subject"))||exp<=now||exp>Math.min(now+60,session)||session>now+MAX_SESSION)throw invalid();
        return new Identity((String)v.get("subject"),tg,exp,session,exchange?exactTicket(v.get("handle")):null);
    }
    public static IllegalArgumentException invalid(){return new IllegalArgumentException("sso_invalid");}
}
