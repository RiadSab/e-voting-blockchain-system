package com.evote.backend.election.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;
import java.util.UUID;

@Data
public class ElectionCreateRequest {

    @NotBlank
    private String title;

    @NotBlank
    private String ipfsCid;


    @NotBlank
    private String metadataHash;

    @NotBlank
    private String pkx;

    @NotBlank
    private String pky;

    @NotNull @Positive
    private Long registrationStartTime;
    @NotNull @Positive
    private Long registrationEndTime;

    @NotNull @Positive
    private Long startTime;

    @NotNull @Positive
    private Long endTime;

    @NotBlank
    private String electoralAuthority;

    private String tallyVerifier; // we can use the authority as default tally verifier

    @NotNull @Size(min = 2, max = 32)
    private List<@NotNull UUID> candidateIds;
    // Semaphore address: passed by the Factory
    // Semaphore groupId: created internally by Factory using Semaphore interface
}
