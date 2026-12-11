package com.evote.backend.blockchain.remote;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import java.net.http.HttpClient;
import java.time.Duration;

@Component
public class TxServiceClient {
    private final RestClient client;
    public TxServiceClient(@Value("${tx-service.url}") String url, @Value("${tx-service.token}") String token) {
        if (token.length() < 32) throw new IllegalArgumentException("TX_SERVICE_TOKEN must have at least 32 characters");
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build());
        factory.setReadTimeout(Duration.ofSeconds(10));
        client = RestClient.builder().baseUrl(url).requestFactory(factory)
                .defaultHeader("Authorization", "Bearer " + token).build();
    }
    public TxOperation submit(String path, String key, String json) {
        return client.post().uri(path).contentType(MediaType.APPLICATION_JSON)
                .header("Idempotency-Key", key).body(json).retrieve().body(TxOperation.class);
    }
    public TxOperation get(String id) {
        return client.get().uri("/internal/operations/{id}", id).retrieve().body(TxOperation.class);
    }
}
