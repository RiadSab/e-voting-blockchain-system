package com.evote.backend.election.dto;

import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

// Candidate order becomes ballot slot order. Times are Unix seconds. Voters must be minimumAge on the first voting day.
public record ElectionCreateRequest(
        @NotBlank @Size(max = 200) String title,
        @NotNull @Size(max = 2000) String description,
        @NotNull @Pattern(regexp = "0x[0-9a-fA-F]{1,64}") String publicKeyX,
        @NotNull @Pattern(regexp = "0x[0-9a-fA-F]{1,64}") String publicKeyY,
        @NotNull @Positive Long registrationStart,
        @NotNull @Positive Long registrationEnd,
        @NotNull @Positive Long votingStart,
        @NotNull @Positive Long votingEnd,
        @NotNull @Size(min = 2, max = 32) List<@NotNull UUID> candidateIds,
        @NotNull @Min(0) @Max(120) Integer minimumAge) {

    @AssertTrue(message = "Dates must be in order: registration, then voting")
    public boolean isScheduleOrdered() {
        if (registrationStart == null || registrationEnd == null || votingStart == null || votingEnd == null) return true;
        return registrationStart < registrationEnd && registrationEnd <= votingStart && votingStart < votingEnd;
    }
}
