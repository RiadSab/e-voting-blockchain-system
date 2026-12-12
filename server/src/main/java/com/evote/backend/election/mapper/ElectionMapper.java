package com.evote.backend.election.mapper;

import com.evote.backend.candidate.dto.CandidateView;
import com.evote.backend.election.dto.ElectionDraft;
import com.evote.backend.election.dto.ElectionView;
import com.evote.backend.election.entity.Election;

import java.math.BigInteger;
import java.util.Map;
import java.util.UUID;

public final class ElectionMapper {
    private ElectionMapper() {}

    public static Election toEntity(UUID id, ElectionDraft draft, Map<String, String> chainResult) {
        var request = draft.request();
        var entity = new Election();
        entity.setId(id);
        entity.setTitle(request.title());
        entity.setDescription(request.description());
        entity.setPublicKeyX(request.publicKeyX());
        entity.setPublicKeyY(request.publicKeyY());
        entity.setRegistrationStartTime(request.registrationStart());
        entity.setRegistrationEndTime(request.registrationEnd());
        entity.setStartTime(request.votingStart());
        entity.setEndTime(request.votingEnd());
        entity.setMinimumAge(request.minimumAge());
        entity.setMetadataCid(draft.metadata().cid());
        entity.setMetadataHash(draft.metadata().hash());
        entity.setContractAddress(chainResult.get("electionAddress"));
        entity.setElectionIdOnChain(chainResult.get("electionId"));
        entity.setSemaphoreGroupId(Long.valueOf(chainResult.get("semaphoreGroupId")));
        return entity;
    }

    public static ElectionView toView(Election e, BigInteger chainId, String semaphoreAddress) {
        return new ElectionView(e.getId(), e.getTitle(), e.getDescription(),
                chainId.toString(), e.getElectionIdOnChain(), e.getContractAddress(),
                semaphoreAddress, e.getSemaphoreGroupId().toString(),
                e.getPublicKeyX(), e.getPublicKeyY(), e.getMetadataCid(), e.getMetadataHash(),
                e.getRegistrationStartTime(), e.getRegistrationEndTime(), e.getStartTime(), e.getEndTime(), e.getMinimumAge(),
                e.getCandidates().stream().map(CandidateView::of).toList());
    }
}
