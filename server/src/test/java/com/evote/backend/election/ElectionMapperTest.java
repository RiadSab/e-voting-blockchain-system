package com.evote.backend.election;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.mapper.ElectionMapper;
import org.junit.jupiter.api.Test;
import java.math.BigInteger;
import static org.junit.jupiter.api.Assertions.*;

class ElectionMapperTest {
    @Test void viewCarriesWhatTheBrowserNeedsToVote() {
        var request = new ElectionCreateRequest();
        request.setTitle("Council");
        request.setPkx("0x1");
        request.setPky("0x2");
        request.setRegistrationStartTime(10L);
        request.setEndTime(40L);
        var election = ElectionMapper.toElectionEntity(request, 7L, "0xelection", BigInteger.ONE);
        var candidate = new Candidate();
        candidate.setSlotIndex(0);
        election.getCandidates().add(candidate);

        var view = ElectionMapper.toView(election, BigInteger.valueOf(31337), "0xsemaphore");

        assertEquals("Council", view.title());
        assertEquals("31337", view.chainId());
        assertEquals("1", view.onChainId());
        assertEquals("0xelection", view.contractAddress());
        assertEquals("7", view.semaphoreGroupId());
        assertEquals("0x1", view.publicKeyX());
        assertEquals(10L, view.registrationStart());
        assertEquals(40L, view.votingEnd());
        assertEquals(0, view.candidates().get(0).slot());
    }
}
