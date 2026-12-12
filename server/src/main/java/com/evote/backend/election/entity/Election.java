package com.evote.backend.election.entity;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.shared.base.BaseEntityUuid;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.OneToMany;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;


@EqualsAndHashCode(callSuper = true)
@Data
@Entity
@Table(name = "elections")

public class Election extends BaseEntityUuid {

    private String title;
    @Column(columnDefinition = "text")
    private String description;
    private String electionIdOnChain;
    private String contractAddress;
    private String metadataCid;
    private String metadataHash;
    private String publicKeyX;
    private String publicKeyY;
    private Long semaphoreGroupId;
    private Long registrationStartTime;
    private Long registrationEndTime;
    private Long startTime;
    private Long endTime;
    private Integer minimumAge;

    @jakarta.persistence.OrderBy("slotIndex ASC")
    @OneToMany
    @JoinColumn(name = "election_id", insertable = false, updatable = false)
    private List<Candidate> candidates = new java.util.ArrayList<>();
}
