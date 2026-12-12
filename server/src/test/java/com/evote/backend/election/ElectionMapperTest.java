package com.evote.backend.election;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.dto.ElectionDraft;
import com.evote.backend.election.mapper.ElectionMapper;
import com.evote.backend.election.metadata.PinnedMetadata;
import org.junit.jupiter.api.Test;
import java.math.BigInteger;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class ElectionMapperTest {
    @Test void viewCarriesWhatTheBrowserNeedsToVote() {
        var request = new ElectionCreateRequest("Council", "", "0x1", "0x2", 10L, 20L, 30L, 40L, List.of(), 18);
        var id = UUID.randomUUID();
        var election = ElectionMapper.toEntity(id, new ElectionDraft(request, new PinnedMetadata("cid", "0xhash")),
                Map.of("electionId", "1", "electionAddress", "0xelection", "semaphoreGroupId", "7"));
        var candidate = new Candidate();
        candidate.setSlotIndex(0);
        election.getCandidates().add(candidate);

        var view = ElectionMapper.toView(election, BigInteger.valueOf(31337), "0xsemaphore");

        assertEquals(id, view.id());
        assertEquals("31337", view.chainId());
        assertEquals("1", view.onChainId());
        assertEquals("0xelection", view.contractAddress());
        assertEquals("7", view.semaphoreGroupId());
        assertEquals("0x1", view.publicKeyX());
        assertEquals(10L, view.registrationStart());
        assertEquals(40L, view.votingEnd());
        assertEquals(18, view.minimumAge());
        assertEquals(0, view.candidates().get(0).slot());
    }
}
