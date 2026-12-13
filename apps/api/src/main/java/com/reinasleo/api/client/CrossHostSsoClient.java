package com.reinasleo.api.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.security.CrossHostSsoCrypto;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.io.ByteArrayOutputStream;
import java.net.*;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.Flow;

/** Fixed TLS peer, no proxy/cookies/redirects/retries; cap applies before accumulation. */
@Component
public class CrossHostSsoClient {
    private final HttpClient http;
    private final ObjectMapper json=new ObjectMapper();
    private final CrossHostSsoCrypto crypto;
    @org.springframework.beans.factory.annotation.Autowired
    public CrossHostSsoClient(CrossHostSsoCrypto crypto){
        this(crypto,HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3))
          .followRedirects(HttpClient.Redirect.NEVER).proxy(new ProxySelector(){
            public List<Proxy> select(URI uri){return List.of(Proxy.NO_PROXY);}
            public void connectFailed(URI uri,SocketAddress address,java.io.IOException ex){}
          }).build());
    }
    CrossHostSsoClient(CrossHostSsoCrypto crypto,HttpClient http){this.crypto=crypto;this.http=http;}
    public CrossHostSsoCrypto.Identity call(String operation,Map<String,Object> input,boolean exchange){
        if(!Set.of("exchange","inspect").contains(operation)||exchange!=operation.equals("exchange"))throw unavailable();
        var fields=new HashMap<>(input);String nonce=crypto.opaque();fields.put("nonce",nonce);
        CompletableFuture<HttpResponse<byte[]>> future=null;
        try{
            byte[] body=json.writeValueAsBytes(fields);if(body.length>4096)throw unavailable();
            var request=HttpRequest.newBuilder(URI.create(CrossHostSsoCrypto.ANALYTICS_ISSUER+"/"+operation))
                .timeout(Duration.ofSeconds(3)).header("Content-Type","application/json").header("Accept","application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            future=http.sendAsync(request,info->new LimitedBody());
            var response=future.get(3,TimeUnit.SECONDS);
            if(response.statusCode()==401||response.statusCode()==403)throw new ResponseStatusException(HttpStatus.valueOf(response.statusCode()),"sso_not_available");
            if(response.statusCode()!=200||response.headers().firstValue("Set-Cookie").isPresent()
               ||!response.headers().firstValue("Content-Type").orElse("").split(";")[0].equals("application/json"))throw unavailable();
            return CrossHostSsoCrypto.peer(response.body(),nonce,exchange,Instant.now().getEpochSecond());
        }catch(ResponseStatusException e){throw e;}
        catch(InterruptedException e){Thread.currentThread().interrupt();throw unavailable();}
        catch(Exception e){throw unavailable();}
        finally{if(future!=null&&!future.isDone())future.cancel(true);}
    }
    static ResponseStatusException unavailable(){return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"sso_unavailable");}
    static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        final CompletableFuture<byte[]> result=new CompletableFuture<>();final ByteArrayOutputStream out=new ByteArrayOutputStream();Flow.Subscription subscription;int count;
        public CompletionStage<byte[]> getBody(){return result;}
        public void onSubscribe(Flow.Subscription s){if(subscription!=null){s.cancel();return;}subscription=s;s.request(1);}
        public void onNext(List<ByteBuffer> buffers){
            if(result.isDone())return;
            for(var b:buffers){int n=b.remaining();if(n>CrossHostSsoCrypto.BODY_CAP-count){subscription.cancel();result.completeExceptionally(new IllegalArgumentException("sso_body_cap"));return;}byte[] bytes=new byte[n];b.get(bytes);out.writeBytes(bytes);count+=n;}
            subscription.request(1);
        }
        public void onError(Throwable e){result.completeExceptionally(e);}
        public void onComplete(){result.complete(out.toByteArray());}
    }
}
