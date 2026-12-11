package com.evote.backend.election.mapper;

import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.dto.ElectionDetailsDto;
import com.evote.backend.election.dto.ElectionSummaryDto;
import com.evote.backend.shared.enums.ElectionStatus;
import com.evote.backend.election.entity.Election;
import org.springframework.stereotype.Component;

import java.math.BigInteger;

@Component
public class ElectionMapper {
    public static Election toElectionEntity(ElectionCreateRequest request, Long semaphoreGroupId, String contractAddress, BigInteger electionIdOnChain) {
        Election entity = new Election();
        entity.setMetadataCid(request.getIpfsCid());
        entity.setMetadataHash(request.getMetadataHash());
        entity.setPublicKeyX(request.getPkx());
        entity.setPublicKeyY(request.getPky());
        entity.setStartTime(request.getStartTime());
        entity.setEndTime(request.getEndTime());
        entity.setClosed(false);
        entity.setTitle(request.getTitle());
        entity.setRegistrationStartTime(request.getRegistrationStartTime());
        entity.setRegistrationEndTime(request.getRegistrationEndTime());
        entity.setTallyPublished(false);
        entity.setContractAddress(contractAddress);
        entity.setSemaphoreGroupId(semaphoreGroupId);
        entity.setElectionIdOnChain(electionIdOnChain.toString());
        return entity;
    }

    public static ElectionStatus phase(Election election, long now) {
        if (election.isTallyPublished() || (election.getEndTime() != null && now > election.getEndTime()))
            return ElectionStatus.COMPLETED;
        if (election.getStartTime() != null && now >= election.getStartTime()) return ElectionStatus.ONGOING;
        if (election.getRegistrationEndTime() != null && now > election.getRegistrationEndTime())
            return ElectionStatus.REGISTRATION_COMPLETED;
        if (election.getRegistrationStartTime() != null && now >= election.getRegistrationStartTime())
            return ElectionStatus.REGISTRATION;
        return ElectionStatus.UPCOMING;
    }

    public static ElectionSummaryDto toElectionSummaryDto(Election election) {
        return new ElectionSummaryDto(
                election.getId().toString(),
                election.getTitle(),
                election.getContractAddress(),
                election.getMetadataCid(),
                election.getStartTime(),
                election.getEndTime(),
                phase(election, java.time.Instant.now().getEpochSecond()),
                election.isClosed(),
                election.isTallyPublished()
        );
    }

    public static ElectionDetailsDto toElectionDetailsDto(Election election) {
        return new ElectionDetailsDto(
                election.getId().toString(),
                election.getTitle(),
                election.getContractAddress(),
                election.getMetadataCid(),
                election.getMetadataHash(),
                election.getStartTime(),
                election.getEndTime(),
                phase(election, java.time.Instant.now().getEpochSecond()),
                election.getSemaphoreGroupId() != null ? election.getSemaphoreGroupId().toString() : null,
                election.isTallyPublished(),
                election.getCandidates()
        );
    }
}