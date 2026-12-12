package com.evote.backend;

import com.evote.backend.blockchain.config.DeploymentsInfo;
import com.evote.backend.blockchain.remote.ChainOperation;
import com.evote.backend.blockchain.remote.ChainOperationRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import java.math.BigInteger;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:evote;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.driver-class-name=org.h2.Driver", "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect", "spring.jpa.hibernate.ddl-auto=create-drop",
    "tx-service.token=test-service-token-at-least-32-characters", "tx-service.poll-ms=3600000",
    "cnie.hash-key=test-card-hash-key-at-least-32-characters",
    "logging.level.org.springframework=ERROR", "logging.level.org.hibernate=ERROR"
})
class EvoteBackendApplicationTests {
    @org.springframework.test.context.DynamicPropertySource
    static void cardAuthority(org.springframework.test.context.DynamicPropertyRegistry registry) {
        registry.add("cnie.issuer-public-key", com.evote.backend.voter.TestCards::publicKey);
    }
    @TestBean(methodName="localChainId") BigInteger rpcChainId;
    @TestBean(methodName="localDeployments") DeploymentsInfo deploymentsInfo;
    @TestBean(methodName="localDecoder") JwtDecoder jwtDecoder;
    @TestBean(methodName="localClient") com.evote.backend.blockchain.remote.TxServiceClient txServiceClient;
    static BigInteger localChainId() { return BigInteger.valueOf(31337); }
    static DeploymentsInfo localDeployments() {
        return new DeploymentsInfo(localChainId(),"test","0x0000000000000000000000000000000000000001","0x0000000000000000000000000000000000000002");
    }
    static JwtDecoder localDecoder() {
        return token -> org.springframework.security.oauth2.jwt.Jwt.withTokenValue(token).header("alg","test").subject(token)
                .claim("realm_access", java.util.Map.of("roles", java.util.List.of("admin".equals(token) ? "ADMIN" : "VOTER"))).build();
    }
    static com.evote.backend.blockchain.remote.TxServiceClient localClient() { return new FakeClient(); }
    static class FakeClient extends com.evote.backend.blockchain.remote.TxServiceClient {
        final java.util.Set<String> accepted = new java.util.HashSet<>();
        static final java.util.Set<String> refused = java.util.concurrent.ConcurrentHashMap.newKeySet();
        FakeClient() { super("http://127.0.0.1:1", "x".repeat(32)); }
        @Override public com.evote.backend.blockchain.remote.TxOperation submit(String path, String key, String json) {
            if (refused.contains(key)) return new com.evote.backend.blockchain.remote.TxOperation(key,"failed",null,null,null,
                    java.util.Map.of("code","CONTRACT_REJECTED","message","refused"));
            if (accepted.add(key)) throw new org.springframework.web.client.ResourceAccessException("Response lost after acceptance");
            return new com.evote.backend.blockchain.remote.TxOperation(key,"submitted","0xhash",null,null,null);
        }
        @Override public com.evote.backend.blockchain.remote.TxOperation get(String id) {
            return new com.evote.backend.blockchain.remote.TxOperation(id,"confirmed","0xhash","9",
                    java.util.Map.of("electionId","1","electionAddress","0x0000000000000000000000000000000000000003","semaphoreGroupId","1"),null);
        }
    }
    @Autowired com.evote.backend.blockchain.remote.TransactionCoordinator transactions;
    @Autowired com.evote.backend.election.repository.ElectionRepository elections;
    @Autowired com.evote.backend.candidate.repository.CandidateRepository candidates;
    @org.springframework.beans.factory.annotation.Value("${local.server.port}") int port;

    @Autowired ChainOperationRepository operations;
    @Test void contextLoadsAndPersistsOperationsWithoutSigningCredentials() {
        var op=new ChainOperation(); op.setKind("register"); op.setPath("/test"); op.setPayload("{}");
        operations.saveAndFlush(op);
        assertEquals("queued",operations.findById(op.getId()).orElseThrow().getState());
    }
    @Test void resumesAcceptedOperationAndAppliesConfirmedCreationOnce() {
        var candidate1=candidates.saveAndFlush(new com.evote.backend.candidate.entity.Candidate());
        var candidate2=candidates.saveAndFlush(new com.evote.backend.candidate.entity.Candidate());
        var request=new com.evote.backend.election.dto.ElectionCreateRequest("Test","","0x1","0x2",10L,20L,30L,40L,
                java.util.List.of(candidate2.getId(),candidate1.getId()),18);
        var draft=new com.evote.backend.election.dto.ElectionDraft(request,new com.evote.backend.election.metadata.PinnedMetadata("cid","0xhash"));
        var id=java.util.UUID.randomUUID(); var body=java.util.Map.of("pkx","1");
        assertEquals("queued", transactions.submit(id,"create",id,"/internal/elections",body,draft).state());
        assertTrue(operations.findById(id).isPresent());
        assertEquals("submitted", transactions.submit(id,"create",id,"/internal/elections",body,draft).state());
        assertEquals("confirmed",transactions.status(id).state());
        assertEquals("confirmed",transactions.status(id).state());
        assertEquals("Test",elections.findById(id).orElseThrow().getTitle());
        assertEquals(0,candidates.findById(candidate2.getId()).orElseThrow().getSlotIndex());
        assertEquals(1,candidates.findById(candidate1.getId()).orElseThrow().getSlotIndex());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> transactions.submit(id,"create",id,"/internal/elections",java.util.Map.of("pkx","2"),draft));
    }
    private int status(String path, String token) throws Exception {
        var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:"+port+path));
        if (token!=null) request.header("Authorization","Bearer "+token);
        return java.net.http.HttpClient.newHttpClient().send(request.build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode();
    }
    @Test void catalogIsPublicAndOtherRoutesFollowRoles() throws Exception {
        var missing=java.util.UUID.randomUUID();
        assertEquals(200,status("/api/public/elections",null));
        assertEquals(404,status("/api/public/elections/"+missing,null));
        assertEquals(401,status("/api/admin/candidates",null));
        assertEquals(403,status("/api/admin/candidates","voter"));
        assertEquals(200,status("/api/admin/candidates","admin"));
        assertEquals(403,status("/api/voter/elections/"+missing+"/registration","admin"));
        assertEquals(404,status("/api/voter/elections/"+missing+"/registration","voter"));
    }
    @Test void onlyTheClientOriginMayReadFromABrowser() throws Exception {
        assertEquals("http://localhost:5173",allowedOrigin("http://localhost:5173"));
        assertNull(allowedOrigin("http://evil.test"));
    }
    private String allowedOrigin(String origin) throws Exception {
        var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:"+port+"/api/public/elections"))
                .header("Origin",origin).build();
        return java.net.http.HttpClient.newHttpClient().send(request,java.net.http.HttpResponse.BodyHandlers.discarding())
                .headers().firstValue("Access-Control-Allow-Origin").orElse(null);
    }
    @Test void aFailedOperationIsRetriedWithANewKey() {
        var id=java.util.UUID.randomUUID();
        FakeClient.refused.add(id.toString());
        assertEquals("failed",transactions.submit(id,"register",id,"/test",java.util.Map.of("c","1"),java.util.Map.of()).state());
        transactions.submit(id,"register",id,"/test",java.util.Map.of("c","2"),java.util.Map.of());
        assertEquals("submitted",transactions.status(id).state());
        assertEquals("confirmed",transactions.status(id).state());
        assertEquals(1,operations.findById(id).orElseThrow().getAttempt());
        assertEquals("{\"c\":\"2\"}",operations.findById(id).orElseThrow().getPayload());
    }
    private java.net.http.HttpResponse<String> post(String path, String token, String body) throws Exception {
        var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:"+port+path))
                .header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString(body));
        if (token!=null) request.header("Authorization","Bearer "+token);
        return java.net.http.HttpClient.newHttpClient().send(request.build(),java.net.http.HttpResponse.BodyHandlers.ofString());
    }
    private String cardJson(com.evote.backend.voter.card.IdCard card) {
        return "{\"format\":\""+card.format()+"\",\"dg1\":\""+card.dg1()+"\",\"signature\":\""+card.signature()+"\"}";
    }
    @Test void eachCardRegistersOncePerElection() throws Exception {
        var election=new com.evote.backend.election.entity.Election();
        election.setTitle("Cards"); election.setContractAddress("0x0000000000000000000000000000000000000004");
        election.setMinimumAge(18); election.setStartTime(java.time.Instant.now().plusSeconds(86400).getEpochSecond());
        election.setSemaphoreGroupId(9L); election.setElectionIdOnChain("9");
        elections.saveAndFlush(election);
        String base="/api/voter/elections/"+election.getId()+"/registration";
        var card=cardJson(com.evote.backend.voter.TestCards.card("CD730551","1987-07-21","2099-01-01"));
        var young=cardJson(com.evote.backend.voter.TestCards.card("EE905173","2020-05-30","2099-01-01"));

        assertEquals(401,post(base+"/card",null,card).statusCode());
        assertEquals(403,post(base+"/card","admin",card).statusCode());
        var checked=post(base+"/card","voter-a",card);
        assertEquals(200,checked.statusCode()); assertTrue(checked.body().contains("OMAR"));
        var tooYoung=post(base+"/card","voter-a",young);
        assertEquals(403,tooYoung.statusCode()); assertTrue(tooYoung.body().contains("TOO_YOUNG"));

        assertEquals(202,post(base,"voter-a","{\"identityCommitment\":\"123\",\"card\":"+card+"}").statusCode());
        assertEquals(202,post(base,"voter-a","{\"identityCommitment\":\"123\",\"card\":"+card+"}").statusCode());
        var reused=post(base,"voter-b","{\"identityCommitment\":\"456\",\"card\":"+card+"}");
        assertEquals(409,reused.statusCode()); assertTrue(reused.body().contains("CARD_ALREADY_USED"));
        assertEquals(400,post(base,"voter-b","{\"identityCommitment\":\"456\"}").statusCode());
    }
    @Test void aRepeatedCandidateRequestCreatesOneCandidate() throws Exception {
        var key=java.util.UUID.randomUUID().toString();
        java.util.function.Function<String,java.net.http.HttpResponse<String>> add=body -> {
            try {
                var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:"+port+"/api/admin/candidates"))
                        .header("Authorization","Bearer admin").header("Content-Type","application/json").header("Idempotency-Key",key)
                        .POST(java.net.http.HttpRequest.BodyPublishers.ofString(body)).build();
                return java.net.http.HttpClient.newHttpClient().send(request,java.net.http.HttpResponse.BodyHandlers.ofString());
            } catch (Exception e) { throw new IllegalStateException(e); }
        };
        long before=candidates.count();
        var first=add.apply("{\"firstName\":\"Amina\",\"lastName\":\"Haddad\"}");
        var again=add.apply("{\"firstName\":\"Amina\",\"lastName\":\"Haddad\"}");
        assertEquals(201,first.statusCode());
        assertEquals(first.body(),again.body());
        assertEquals(before+1,candidates.count());
        assertEquals(409,add.apply("{\"firstName\":\"Bilal\",\"lastName\":\"Mansour\"}").statusCode());
        assertEquals(400,post("/api/admin/candidates","admin","{\"firstName\":\"Omar\",\"lastName\":\"Tazi\"}").statusCode());
    }
    @Test void adminMutationsRequireAdminAndLegacyVoteRouteIsBlocked() throws Exception {
        var http=java.net.http.HttpClient.newHttpClient();
        String base="http://127.0.0.1:"+port;
        var builder=java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/api/admin/elections"))
                .header("Content-Type","application/json").header("Idempotency-Key",java.util.UUID.randomUUID().toString())
                .POST(java.net.http.HttpRequest.BodyPublishers.ofString("{}"));
        assertEquals(401,http.send(builder.build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
        assertEquals(403,http.send(builder.setHeader("Authorization","Bearer voter").build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
        assertEquals(400,http.send(builder.setHeader("Authorization","Bearer admin").build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
        var vote=java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/api/elections/"+java.util.UUID.randomUUID()+"/votes"))
                .header("Authorization","Bearer voter").header("Content-Type","application/json")
                .POST(java.net.http.HttpRequest.BodyPublishers.ofString("{}"));
        assertEquals(403,http.send(vote.build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
    }

}
