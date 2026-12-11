package com.evote.backend.election.metadata;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

@Component
public class IpfsClient {
    private final RestClient client;

    public IpfsClient(@Value("${ipfs.api-url}") String url) {
        client = RestClient.create(url);
    }

    public String add(byte[] content) {
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("file", new ByteArrayResource(content) {
            @Override public String getFilename() { return "metadata.json"; }
        });
        try {
            var added = client.post().uri("/api/v0/add?cid-version=1&pin=true")
                    .contentType(MediaType.MULTIPART_FORM_DATA).body(form).retrieve().body(Map.class);
            return (String) added.get("Hash");
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "IPFS is not reachable", e);
        }
    }
}
