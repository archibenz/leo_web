package com.reinasleo.api.controller;

import com.reinasleo.api.dto.storefront.StorefrontColour;
import com.reinasleo.api.dto.storefront.StorefrontProduct;
import com.reinasleo.api.dto.storefront.StorefrontResponse;
import com.reinasleo.api.service.StorefrontService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class StorefrontControllerTest {

    @Autowired private MockMvc mockMvc;
    @MockitoBean private StorefrontService storefrontService;

    @Test
    void storefront_isPublicAndSerialisesWhiteProductShape() throws Exception {
        StorefrontColour c = new StorefrontColour("wb-1", "camel", "#b89a6e", "Camel", "Кэмел", 1L,
                new BigDecimal("25000"), null, "/i/c.jpg", List.of());
        StorefrontProduct p = new StorefrontProduct("m1", 2, "palto", "Coat", "Пальто", "outerwear",
                new BigDecimal("25000"), null, "d", "о", null, null, "w", "ш", "c", "у",
                List.of(c), List.of("S", "M"), "/i/m.jpg", List.of(), 1L, "aw26", 2, null, null);
        when(storefrontService.getStorefront()).thenReturn(new StorefrontResponse(List.of(p), List.of(), List.of()));

        mockMvc.perform(get("/api/catalog/storefront"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.products[0].key").value(2))
                .andExpect(jsonPath("$.products[0].colors[0].id").value("wb-1"))
                .andExpect(jsonPath("$.products[0].colors[0].price").value(25000))
                .andExpect(jsonPath("$.products[0].colors[0].sale").doesNotExist())
                .andExpect(jsonPath("$.products[0].storyEn").doesNotExist())
                .andExpect(jsonPath("$.sets").isArray())
                .andExpect(jsonPath("$.sections").isArray());
    }

    @Test
    void storefront_emitsEtagAndCacheControl_andReturns304OnMatchingIfNoneMatch() throws Exception {
        StorefrontResponse response = new StorefrontResponse(List.of(), List.of(), List.of());
        when(storefrontService.getStorefront()).thenReturn(response);

        var first = mockMvc.perform(get("/api/catalog/storefront"))
                .andExpect(status().isOk())
                .andExpect(header().exists("ETag"))
                .andExpect(header().string("Cache-Control", "public, max-age=60, stale-while-revalidate=300"))
                .andReturn().getResponse();

        String etag = first.getHeader("ETag");
        assertThat(etag).isNotBlank().matches("^\"sha256-[0-9a-f]{32}\"$");
        assertThat(first.getHeaders("Cache-Control"))
                .containsExactly("public, max-age=60, stale-while-revalidate=300");

        var notModified = mockMvc.perform(get("/api/catalog/storefront").header("If-None-Match", etag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", etag))
                .andExpect(header().string("Cache-Control", "public, max-age=60, stale-while-revalidate=300"))
                .andExpect(content().string(""))
                .andReturn().getResponse();
        assertThat(notModified.getHeaders("Cache-Control"))
                .containsExactly("public, max-age=60, stale-while-revalidate=300");

        mockMvc.perform(get("/api/catalog/storefront").header("If-None-Match", "\"other\", W/" + etag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", etag));

        mockMvc.perform(get("/api/catalog/storefront").header("If-None-Match", "*"))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", etag));

        mockMvc.perform(get("/api/catalog/storefront").header("If-None-Match", "\"sha256-00000000000000000000000000000000\""))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", etag))
                .andExpect(jsonPath("$.products").isArray());

        StorefrontColour c = new StorefrontColour("wb-2", "black", "#111111", "Black", "Чёрный", 2L,
                new BigDecimal("19000"), null, "/i/b.jpg", List.of());
        StorefrontProduct p = new StorefrontProduct("m2", 3, "coat", "Coat", "Пальто", "outerwear",
                new BigDecimal("19000"), null, "d", "о", null, null, "w", "ш", "c", "у",
                List.of(c), List.of("M"), "/i/m2.jpg", List.of(), 2L, "aw26", 1, null, null);
        when(storefrontService.getStorefront()).thenReturn(new StorefrontResponse(List.of(p), List.of(), List.of()));

        String updatedEtag = mockMvc.perform(get("/api/catalog/storefront").header("If-None-Match", etag))
                .andExpect(status().isOk())
                .andExpect(header().exists("ETag"))
                .andReturn().getResponse().getHeader("ETag");
        assertThat(updatedEtag).isNotEqualTo(etag).matches("^\"sha256-[0-9a-f]{32}\"$");
    }

    @Test
    void lookbook_emitsSingleCacheControlHeader() throws Exception {
        var response = mockMvc.perform(get("/api/lookbook"))
                .andExpect(status().isOk())
                .andReturn().getResponse();
        assertThat(response.getHeaders("Cache-Control")).hasSize(1);
    }
}
