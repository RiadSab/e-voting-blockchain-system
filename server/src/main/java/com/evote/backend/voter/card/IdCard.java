package com.evote.backend.voter.card;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** What a scan sends: the chip's holder data (dg1, base64 JSON) and the issuer's signature over those bytes. */
public record IdCard(@NotBlank String format, @NotBlank @Size(max = 4096) String dg1, @NotBlank @Size(max = 512) String signature) {}
