package com.evote.backend.election.metadata;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.election.dto.ElectionCreateRequest;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class MetadataServiceTest {
    @Test void encodesTheSameBytesEveryTime() {
        var candidate = new Candidate();
        candidate.setFirstName("Amina");
        candidate.setLastName("Él");
        var request = new ElectionCreateRequest("Council", "", "0x1", "0x2", 10L, 20L, 30L, 40L, List.of(), 18);
        var bytes = new MetadataService(null, new ObjectMapper()).canonicalBytes(request, List.of(candidate), BigInteger.TEN);
        assertEquals("{\"candidates\":[{\"name\":\"Amina Él\",\"party\":\"\",\"slot\":0}],\"chainId\":10,\"description\":\"\",\"minimumAge\":18,"
                + "\"publicKey\":{\"x\":\"0x1\",\"y\":\"0x2\"},\"registration\":{\"end\":20,\"start\":10},\"title\":\"Council\","
                + "\"type\":\"evote-election-metadata\",\"version\":1,\"voting\":{\"end\":40,\"start\":30}}",
                new String(bytes, StandardCharsets.UTF_8));
    }
}
