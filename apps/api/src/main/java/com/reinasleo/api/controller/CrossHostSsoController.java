package com.reinasleo.api.controller;

import com.reinasleo.api.model.User;
import com.reinasleo.api.security.*;
import com.reinasleo.api.service.CrossHostSsoService;
import jakarta.servlet.http.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

@RestController
@RequestMapping("/api/auth/sso")
public class CrossHostSsoController {
    public static final String FLOW="__Host-rl_sso_flow",BRIDGE="__Host-rl_sso",SUPPRESS="__Host-rl_sso_suppressed";
    private final CrossHostSsoCrypto crypto;private final CrossHostSsoService service;private final SiteSessionClaims claims;
    private final boolean peerEndpointsEnabled;

    @Autowired
    public CrossHostSsoController(CrossHostSsoCrypto crypto,CrossHostSsoService service,SiteSessionClaims claims,@Value("${app.sso.peer-endpoints-enabled:false}") boolean peerEndpointsEnabled){this.crypto=crypto;this.service=service;this.claims=claims;this.peerEndpointsEnabled=peerEndpointsEnabled;}
    public CrossHostSsoController(CrossHostSsoCrypto crypto,CrossHostSsoService service,SiteSessionClaims claims){this(crypto,service,claims,false);}
    private static Map<String,Object> peerDisabled(HttpServletResponse response){response.setStatus(HttpStatus.SERVICE_UNAVAILABLE.value());return Map.of("error","sso_peer_disabled","message","SSO peer endpoints are disabled");}
    static void headers(HttpServletResponse response){response.setHeader("Cache-Control","no-store");response.setHeader("Referrer-Policy","no-referrer");}
    static void origin(HttpServletRequest request){if(!CrossHostSsoCrypto.SITE.equals(request.getHeader("Origin")))throw CrossHostSsoService.denied();}
    public static String readCookie(HttpServletRequest request,String name){String out=null;var cookies=request.getCookies();if(cookies!=null)for(var c:cookies)if(name.equals(c.getName())){if(out!=null)throw CrossHostSsoService.denied();out=c.getValue();}return out;}
    public static void cookie(HttpServletResponse response,String name,String value,long maxAge){response.addHeader("Set-Cookie",ResponseCookie.from(name,value).httpOnly(true).secure(true).sameSite("Lax").path("/").maxAge(maxAge).build().toString());}
    static Map<String,Object> body(HttpServletRequest request,Set<String> keys)throws java.io.IOException{var value=CrossHostSsoCrypto.parse(request.getInputStream().readNBytes(4097),4096);if(!value.keySet().equals(keys))throw CrossHostSsoCrypto.invalid();return value;}
    @PostMapping("/start")
    public Map<String,Object> start(HttpServletRequest request,HttpServletResponse response,@AuthenticationPrincipal User user)throws java.io.IOException{
        origin(request);headers(response);var body=body(request,Set.of("interactive"));if(!(body.get("interactive")instanceof Boolean interactive))throw CrossHostSsoCrypto.invalid();
        if(user!=null)return Map.of("status","already_signed_in");
        if(Boolean.TRUE.equals(request.getAttribute("sso_native_selected")))throw CrossHostSsoService.denied();
        if(readCookie(request,SUPPRESS)!=null&&!interactive)throw CrossHostSsoService.denied();
        String state=crypto.opaque(),verifier=crypto.opaque();cookie(response,FLOW,crypto.seal("flow",Map.of("state",state,"verifier",verifier,"exp",Instant.now().getEpochSecond()+120,"epoch",CrossHostSsoCrypto.logoutEpoch(readCookie(request,SUPPRESS)))),120);
        return Map.of("status","redirect","url",CrossHostSsoCrypto.ANALYTICS_ISSUER+"/authorize?state="+state+"&challenge="+CrossHostSsoCrypto.challenge(verifier));
    }
    @GetMapping("/authorize")
    public void authorize(HttpServletRequest request,HttpServletResponse response,@AuthenticationPrincipal User user,@RequestParam String state,@RequestParam String challenge)throws java.io.IOException{
        headers(response);CrossHostSsoCrypto.exact(state);CrossHostSsoCrypto.exact(challenge);
        if(!request.getParameterMap().keySet().equals(Set.of("state","challenge"))||request.getParameterMap().values().stream().anyMatch(v->v.length!=1))throw CrossHostSsoCrypto.invalid();
        String location=CrossHostSsoCrypto.ANALYTICS_CALLBACK+"?state="+state;
        if(user==null){response.setStatus(302);response.setHeader("Location",location+"&error=not_signed_in");return;}
        try{String code=service.authorize(claims.requireCookie(request,user.getId()),readCookie(request,AuthCookies.SESSION_COOKIE),state,challenge);location+="&code="+code;}
        catch(com.reinasleo.api.exception.UnauthorizedException|org.springframework.web.server.ResponseStatusException e){location+="&error=not_signed_in";}
        response.setStatus(302);response.setHeader("Location",location);
    }
    @PostMapping("/exchange")
    public Map<String,Object> exchange(HttpServletRequest request,HttpServletResponse response)throws java.io.IOException{
        headers(response);if(!peerEndpointsEnabled)return peerDisabled(response);var b=body(request,Set.of("code","state","verifier","nonce"));
        return service.exchange(CrossHostSsoCrypto.exactTicket(b.get("code")),CrossHostSsoCrypto.exact(b.get("state")),CrossHostSsoCrypto.exact(b.get("verifier")),CrossHostSsoCrypto.exact(b.get("nonce")));
    }
    @PostMapping("/inspect")
    public Map<String,Object> inspect(HttpServletRequest request,HttpServletResponse response)throws java.io.IOException{
        headers(response);if(!peerEndpointsEnabled)return peerDisabled(response);var b=body(request,Set.of("handle","state","nonce"));return service.inspect(CrossHostSsoCrypto.exactTicket(b.get("handle")),CrossHostSsoCrypto.exact(b.get("state")),CrossHostSsoCrypto.exact(b.get("nonce")));
    }
    @PostMapping("/complete")
    public Map<String,Object> complete(HttpServletRequest request,HttpServletResponse response,@AuthenticationPrincipal User user)throws java.io.IOException{
        origin(request);headers(response);var b=body(request,Set.of("code","state"));
        if(user!=null){cookie(response,FLOW,"",0);return Map.of("status","already_signed_in");}
        if(Boolean.TRUE.equals(request.getAttribute("sso_native_selected")))throw CrossHostSsoService.denied();
        var result=service.complete(readCookie(request,FLOW),CrossHostSsoCrypto.exactTicket(b.get("code")),CrossHostSsoCrypto.exact(b.get("state")),readCookie(request,SUPPRESS));
        cookie(response,BRIDGE,result.cookie(),result.expiresAt()-Instant.now().getEpochSecond());cookie(response,FLOW,"",0);
        return Map.of("status",result.status(),"profile_optional",result.status().equals("recognized"));
    }
    @GetMapping("/status")
    public Map<String,Object> status(HttpServletRequest request,HttpServletResponse response,@AuthenticationPrincipal User user){
        headers(response);if(user!=null)return Map.of("recognized",true,"profile_optional",false);
        if(Boolean.TRUE.equals(request.getAttribute("sso_native_selected")))throw CrossHostSsoService.denied();
        String bridge=readCookie(request,BRIDGE);if(bridge==null)return Map.of("recognized",false,"profile_optional",true);
        service.bridge(bridge,readCookie(request,SUPPRESS));return Map.of("recognized",true,"profile_optional",true);
    }
}
