package com.evote.backend.election.metadata;

import com.evote.backend.candidate.entity.Candidate;
import com.evote.backend.election.dto.ElectionCreateRequest;
import lombok.RequiredArgsConstructor;
import org.erdtman.jcs.JsonCanonicalizer;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.math.BigInteger;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class MetadataService {
    private final IpfsClient ipfs;
    private final ObjectMapper json;

    public PinnedMetadata pin(ElectionCreateRequest request, List<Candidate> ordered, BigInteger chainId) {
        byte[] bytes = canonicalBytes(request, ordered, chainId);
        return new PinnedMetadata(ipfs.add(bytes), "0x" + HexFormat.of().formatHex(sha256(bytes)));
    }

    // RFC 8785, so anyone can rebuild the same bytes and hash.
    byte[] canonicalBytes(ElectionCreateRequest request, List<Candidate> ordered, BigInteger chainId) {
        var candidates = new ArrayList<Map<String, Object>>();
        for (int slot = 0; slot < ordered.size(); slot++) {
            var c = ordered.get(slot);
            candidates.add(Map.of("slot", slot, "name", c.getFirstName() + " " + c.getLastName(),
                    "party", c.getPartyName() == null ? "" : c.getPartyName()));
        }
        var document = Map.of(
                "version", 1, "type", "evote-election-metadata", "chainId", chainId.longValueExact(),
                "title", request.title(), "description", request.description(),
                "registration", Map.of("start", request.registrationStart(), "end", request.registrationEnd()),
                "voting", Map.of("start", request.votingStart(), "end", request.votingEnd()),
                "publicKey", Map.of("x", request.publicKeyX(), "y", request.publicKeyY()),
                "minimumAge", request.minimumAge(),
                "candidates", candidates);
        try {
            return new JsonCanonicalizer(json.writeValueAsString(document)).getEncodedUTF8();
        } catch (IOException e) {
            throw new IllegalStateException("Metadata could not be encoded", e);
        }
    }

    private static byte[] sha256(byte[] bytes) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(bytes);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
