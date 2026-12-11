package com.evote.backend.election.mapper;

import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.candidate.dto.CandidateView;
import com.evote.backend.election.dto.ElectionView;
import com.evote.backend.election.entity.Election;

import java.math.BigInteger;

public class ElectionMapper {
    public static Election toElectionEntity(ElectionCreateRequest request, Long semaphoreGroupId, String contractAddress, BigInteger electionIdOnChain) {
        Election entity = new Election();
        entity.setMetadataCid(request.getIpfsCid());
        entity.setMetadataHash(request.getMetadataHash());
        entity.setPublicKeyX(request.getPkx());
        entity.setPublicKeyY(request.getPky());
        entity.setStartTime(request.getStartTime());
        entity.setEndTime(request.getEndTime());
        entity.setTitle(request.getTitle());
        entity.setRegistrationStartTime(request.getRegistrationStartTime());
        entity.setRegistrationEndTime(request.getRegistrationEndTime());
        entity.setContractAddress(contractAddress);
        entity.setSemaphoreGroupId(semaphoreGroupId);
        entity.setElectionIdOnChain(electionIdOnChain.toString());
        return entity;
    }

    public static ElectionView toView(Election e, BigInteger chainId, String semaphoreAddress) {
        return new ElectionView(e.getId(), e.getTitle(), e.getDescription(),
                chainId.toString(), e.getElectionIdOnChain(), e.getContractAddress(),
                semaphoreAddress, e.getSemaphoreGroupId().toString(),
                e.getPublicKeyX(), e.getPublicKeyY(), e.getMetadataCid(), e.getMetadataHash(),
                e.getRegistrationStartTime(), e.getRegistrationEndTime(), e.getStartTime(), e.getEndTime(),
                e.getCandidates().stream().map(CandidateView::of).toList());
    }
}
