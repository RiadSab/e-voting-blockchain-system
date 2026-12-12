package com.evote.backend.blockchain.config;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.math.BigInteger;

@AllArgsConstructor
@Getter
public class DeploymentsInfo {
    private final BigInteger chainId;
    private final String network;
    private final String factory;
    private final String semaphoreAddress;

}
