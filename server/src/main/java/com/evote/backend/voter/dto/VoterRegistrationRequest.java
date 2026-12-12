package com.evote.backend.voter.dto;

import com.evote.backend.voter.card.IdCard;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public record VoterRegistrationRequest(@NotBlank String identityCommitment, @NotNull @Valid IdCard card) {}
