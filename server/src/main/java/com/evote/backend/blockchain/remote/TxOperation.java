package com.evote.backend.blockchain.remote;

import java.util.Map;

public record TxOperation(String operationId, String state, String txHash, String blockNumber,
                          Map<String,String> result, Map<String,String> error) {}
