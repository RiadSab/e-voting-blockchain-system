package com.evote.backend.blockchain;

import com.evote.backend.blockchain.remote.TxServiceClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named="EVOTE_TEST_TX_URL", matches=".+")
class LiveTxServiceTest {
    @Test void javaCreatesElectionThroughLiveTypeScriptService() throws Exception {
        var client=new TxServiceClient(System.getenv("EVOTE_TEST_TX_URL"),System.getenv("EVOTE_TEST_TX_TOKEN"));
        var key=UUID.randomUUID().toString();
        var request=System.getenv("EVOTE_TEST_CREATE_JSON");
        var op=client.submit("/internal/elections",key,request);
        long deadline=System.nanoTime()+java.time.Duration.ofSeconds(30).toNanos();
        while (!java.util.List.of("confirmed","failed").contains(op.state()) && System.nanoTime()<deadline) {
            Thread.sleep(100); op=client.get(op.operationId());
        }
        assertEquals("confirmed",op.state(),String.valueOf(op.error()));
        assertNotNull(op.result().get("electionAddress"));
        assertEquals(op.txHash(),client.submit("/internal/elections",key,request).txHash());
    }
}
