package com.evote.backend.election;

import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.mapper.ElectionMapper;
import com.evote.backend.shared.enums.ElectionStatus;
import org.junit.jupiter.api.Test;
import java.math.BigInteger;
import static org.junit.jupiter.api.Assertions.*;

class ElectionMapperTest {
    @Test void mapsTitleAndDerivesPhaseFromWindows() {
        var request = new ElectionCreateRequest();
        request.setTitle("Council");
        request.setRegistrationStartTime(10L);
        request.setRegistrationEndTime(20L);
        request.setStartTime(30L);
        request.setEndTime(40L);
        var election = ElectionMapper.toElectionEntity(request, 1L, "address", BigInteger.ONE);
        assertEquals("Council", election.getTitle());
        assertFalse(election.isClosed());
        assertEquals(ElectionStatus.UPCOMING, ElectionMapper.phase(election, 9));
        assertEquals(ElectionStatus.REGISTRATION, ElectionMapper.phase(election, 10));
        assertEquals(ElectionStatus.REGISTRATION_COMPLETED, ElectionMapper.phase(election, 21));
        assertEquals(ElectionStatus.ONGOING, ElectionMapper.phase(election, 30));
        assertEquals(ElectionStatus.COMPLETED, ElectionMapper.phase(election, 41));
    }
}
