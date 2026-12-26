package com.reinasleo.api.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpServletResponseWrapper;
import com.reinasleo.api.security.CookieMutationOriginFilter;
import com.reinasleo.api.security.JwtAuthFilter;
import com.reinasleo.api.security.MetricsAuthFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Value("${app.upload.dir:uploads}")
    private String uploadDir;

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/uploads/**")
                .addResourceLocations("file:" + uploadDir + "/");
    }

    @Bean
    public jakarta.servlet.Filter cacheControlFilter() {
        return (request, response, chain) -> {
            if (response instanceof HttpServletResponse res && request instanceof HttpServletRequest req) {
                String method = req.getMethod();
                if ("GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method)) {
                    String path = req.getRequestURI();
                    String defaultCacheControl = null;
                    if (path.startsWith("/api/catalog/")) {
                        defaultCacheControl = "public, max-age=60, stale-while-revalidate=300";
                    } else if (path.startsWith("/api/lookbook")) {
                        defaultCacheControl = "public, max-age=300";
                    }
                    if (defaultCacheControl != null) {
                        res.setHeader("Cache-Control", defaultCacheControl);
                        // Replace instead of appending when a controller writes Cache-Control
                        // via ResponseEntity, avoiding duplicate headers while keeping the
                        // default set before Tomcat can commit a large response body.
                        HttpServletResponse wrapped = new HttpServletResponseWrapper(res) {
                            @Override
                            public void addHeader(String name, String value) {
                                if ("Cache-Control".equalsIgnoreCase(name)) {
                                    super.setHeader(name, value);
                                } else {
                                    super.addHeader(name, value);
                                }
                            }
                        };
                        chain.doFilter(request, wrapped);
                        if (!wrapped.isCommitted() && wrapped.getStatus() >= 400) {
                            wrapped.setHeader("Cache-Control", "no-store");
                        }
                        return;
                    }
                }
            }
            chain.doFilter(request, response);
        };
    }

    @Bean
    public FilterRegistrationBean<CookieMutationOriginFilter> cookieMutationOriginFilterRegistration(
            CookieMutationOriginFilter filter) {
        return disableAutoRegistration(filter);
    }

    @Bean
    public FilterRegistrationBean<JwtAuthFilter> jwtAuthFilterRegistration(JwtAuthFilter filter) {
        return disableAutoRegistration(filter);
    }

    @Bean
    public FilterRegistrationBean<MetricsAuthFilter> metricsAuthFilterRegistration(MetricsAuthFilter filter) {
        return disableAutoRegistration(filter);
    }

    private static <T extends jakarta.servlet.Filter> FilterRegistrationBean<T> disableAutoRegistration(T filter) {
        FilterRegistrationBean<T> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }
}
