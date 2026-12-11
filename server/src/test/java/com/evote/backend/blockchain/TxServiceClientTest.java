package com.evote.backend.blockchain;
import com.evote.backend.blockchain.remote.TxServiceClient;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class TxServiceClientTest {
    @Test void sendsServiceAuthenticationAndStableIdempotencyKey() throws Exception {
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/internal/elections", exchange -> {
            assertEquals("Bearer " + "x".repeat(32),exchange.getRequestHeaders().getFirst("Authorization"));
            assertEquals("create-key",exchange.getRequestHeaders().getFirst("Idempotency-Key"));
            assertEquals("{\"pkx\":\"1\"}",new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
            byte[] response="{\"operationId\":\"id\",\"state\":\"queued\"}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type","application/json");
            exchange.sendResponseHeaders(202,response.length);exchange.getResponseBody().write(response);exchange.close();
        });server.start();
        try {
            var client=new TxServiceClient("http://127.0.0.1:"+server.getAddress().getPort(),"x".repeat(32));
            assertEquals("queued",client.submit("/internal/elections","create-key","{\"pkx\":\"1\"}").state());
        } finally { server.stop(0); }
    }
}
