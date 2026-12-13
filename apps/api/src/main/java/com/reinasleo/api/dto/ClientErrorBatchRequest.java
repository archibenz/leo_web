package com.reinasleo.api.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ClientErrorBatchRequest(@NotEmpty @Size(max = 20) List<@Valid @NotNull Item> events) {

    public record Item(
            @NotBlank @Size(max = 40) String kind,
            @Size(max = 400) String errorClass,
            @Size(max = 2000) String message,
            @Size(max = 20) List<@Size(max = 400) String> frames,
            @Size(max = 300) String route,
            @Min(100) @Max(599) Integer status,
            @Size(max = 60) String browser,
            @Size(max = 60) String release,
            @Min(1) @Max(1000) Integer count
    ) {}
}
