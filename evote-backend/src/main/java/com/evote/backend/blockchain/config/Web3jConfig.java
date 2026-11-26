package com.evote.backend.blockchain.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.web3j.protocol.Web3j;
import org.web3j.protocol.http.HttpService;
import org.web3j.tx.TransactionManager;
import org.web3j.tx.gas.ContractGasProvider;
import org.web3j.tx.gas.StaticGasProvider;
import org.web3j.utils.Convert;

import java.io.IOException;
import java.math.BigInteger;


@Configuration
public class Web3jConfig {
    @Value("${web3j.client-address}")
    private String rpcUrl;


    // Gas config (legacy gas model is fine for Anvil/most dev nets)
    @Value("${GAS_PRICE_GWEI}")
    private long gasPriceGwei;

    @Value("${GAS_LIMIT}")
    private long gasLimit;

    @Bean
    public Web3j web3j() {
        return Web3j.build(new HttpService(rpcUrl));
    }

    @Bean
    public BigInteger rpcChainId(Web3j web3j) {
        try {
            return web3j.ethChainId().send().getChainId();
        } catch (IOException e) {
            throw new IllegalStateException("Failed to fetch chainId from RPC: " + rpcUrl, e);
        }
    }

    //todo: adjust gas provider to use priority fee if needed
    @Bean
    public ContractGasProvider contractGasProvider() {
        // Convert configured gas price from GWEI to WEI
        BigInteger gasPrice = Convert.toWei(String.valueOf(gasPriceGwei), Convert.Unit.GWEI).toBigInteger();
        return new StaticGasProvider(gasPrice, BigInteger.valueOf(gasLimit));
    }

    @Bean
    public TransactionManager web3jTransactionManager(Web3j web3j) {
        return new org.web3j.tx.ReadonlyTransactionManager(web3j, "0x0000000000000000000000000000000000000000");
    }
}
