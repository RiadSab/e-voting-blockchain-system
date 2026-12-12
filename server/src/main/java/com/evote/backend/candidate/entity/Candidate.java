package com.evote.backend.candidate.entity;

import com.evote.backend.shared.base.BaseEntityUuid;
import jakarta.persistence.Entity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.UUID;

@EqualsAndHashCode(callSuper = true)
@Entity
@Data
public class Candidate extends BaseEntityUuid {
    @jakarta.persistence.Column(name = "election_id")
    private UUID electionId;
    private Integer slotIndex;
    private String firstName;
    private String lastName;
    private String partyName;
    // The admin's Idempotency-Key: a repeated request returns this candidate instead of a copy.
    @jakarta.persistence.Column(unique = true)
    private UUID creationKey;
}