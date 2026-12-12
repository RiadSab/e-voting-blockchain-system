// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {Election} from "../src/Election.sol";
import {CpProof, Point, SigmaVerifier, SlotProof} from "../src/SigmaVerifier.sol";
import {Semaphore} from "@semaphore/contracts/Semaphore.sol";
import {SemaphoreVerifier} from "@semaphore/contracts/base/SemaphoreVerifier.sol";
import {ISemaphore} from "@semaphore/contracts/interfaces/ISemaphore.sol";
import {ISemaphoreGroups} from "@semaphore/contracts/interfaces/ISemaphoreGroups.sol";
import {ISemaphoreVerifier} from "@semaphore/contracts/interfaces/ISemaphoreVerifier.sol";
import {Json} from "./utils/Json.sol";

/// Runs a real election from test/fixtures/election.json: ballots and proofs made by crypto/ and Semaphore.
contract ElectionTest is Test {
    using stdJson for string;
    using Json for string;

    uint256 private constant R = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 private constant N = 3;

    struct Vote {
        uint256[] c1x;
        uint256[] c1y;
        uint256[] c2x;
        uint256[] c2y;
        SlotProof[] slots;
        CpProof sum;
        ISemaphore.SemaphoreProof semaphore;
    }

    struct Tally {
        uint256[] counts;
        uint256[2][] shares;
        CpProof[] proofs;
    }

    string private fixture;
    Semaphore private semaphore;
    Election private election;
    address private registrar = makeAddr("registrar");
    address private anyone = makeAddr("anyone");
    uint256 private pkx;
    uint256 private pky;
    uint256 private regStart;
    uint256 private regEnd;
    uint256 private voteStart;
    uint256 private voteEnd;

    function setUp() public {
        vm.warp(1_700_000_000);
        fixture = vm.readFile("test/fixtures/election.json");
        pkx = fixture.readUint(".publicKey.x");
        pky = fixture.readUint(".publicKey.y");
        (regStart, regEnd, voteStart, voteEnd) = (block.timestamp, block.timestamp + 100, block.timestamp + 100, block.timestamp + 200);
        semaphore = new Semaphore(ISemaphoreVerifier(address(new SemaphoreVerifier())));
        // The proofs are bound to this chain, address and election ID.
        address at = fixture.readAddress(".electionAddress");
        deployCodeTo("Election.sol:Election", _args(pkx, pky, regStart, regEnd, voteStart, voteEnd, N, registrar), at);
        election = Election(at);
    }

    function _args(uint256 x, uint256 y, uint256 rs, uint256 re, uint256 vs, uint256 ve, uint256 n, address reg)
        private
        view
        returns (bytes memory)
    {
        return abi.encode(fixture.readUint(".electionId"), keccak256("metadata"), x, y, rs, re, vs, ve, n, reg, address(semaphore));
    }

    function _deploy(bytes memory args) private returns (Election) {
        return Election(deployCode("Election.sol:Election", args));
    }

    function _vote(string memory path) private view returns (Vote memory v) {
        v.c1x = fixture.readUintArray(string.concat(path, ".c1x"));
        v.c1y = fixture.readUintArray(string.concat(path, ".c1y"));
        v.c2x = fixture.readUintArray(string.concat(path, ".c2x"));
        v.c2y = fixture.readUintArray(string.concat(path, ".c2y"));
        v.slots = new SlotProof[](v.c1x.length);
        for (uint256 i; i < v.slots.length; i++) {
            v.slots[i] = fixture.slotProof(Json.at(string.concat(path, ".slotProofs"), i));
        }
        v.sum = fixture.cp(string.concat(path, ".sumProof"));
        string memory p = string.concat(path, ".semaphoreProof");
        uint256[] memory points = fixture.readUintArray(string.concat(p, ".points"));
        v.semaphore = ISemaphore.SemaphoreProof(
            fixture.readUint(string.concat(p, ".merkleTreeDepth")),
            fixture.readUint(string.concat(p, ".merkleTreeRoot")),
            fixture.readUint(string.concat(p, ".nullifier")),
            fixture.readUint(string.concat(p, ".message")),
            fixture.readUint(string.concat(p, ".scope")),
            [points[0], points[1], points[2], points[3], points[4], points[5], points[6], points[7]]
        );
    }

    function _voteOf(uint256 i) private view returns (Vote memory) {
        return _vote(Json.at(".votes", i));
    }

    function _tally() private view returns (Tally memory t) {
        t.counts = fixture.readUintArray(".tally.tallies");
        t.shares = new uint256[2][](N);
        t.proofs = new CpProof[](N);
        for (uint256 i; i < N; i++) {
            uint256[] memory share = fixture.readUintArray(Json.at(".tally.shares", i));
            t.shares[i] = [share[0], share[1]];
            t.proofs[i] = fixture.cp(Json.at(".tally.decryptionProofs", i));
        }
    }

    function _submit(Vote memory v) private {
        vm.prank(anyone);
        election.submitVote(v.c1x, v.c1y, v.c2x, v.c2y, v.slots, v.sum, v.semaphore);
    }

    function _publish(Tally memory t) private {
        vm.prank(anyone);
        election.publishTally(t.counts, t.shares, t.proofs, "bafkreifixture", keccak256("bundle"));
    }

    function _registerAll() private {
        vm.prank(registrar);
        election.registerVoters(fixture.readUintArray(".members"));
    }

    function _castAll() private {
        _registerAll();
        vm.warp(voteStart);
        for (uint256 i; i < N; i++) {
            _submit(_voteOf(i));
        }
    }

    // ---- Construction

    function test_constructor_sets_state_and_owns_its_group() public view {
        assertEq(election.electionId(), 1);
        assertEq(election.publicKeyX(), pkx);
        assertEq(election.candidatesCount(), N);
        assertEq(election.registrar(), registrar);
        assertEq(ISemaphoreGroups(address(semaphore)).getGroupAdmin(election.semaphoreGroupId()), address(election));
        assertEq(uint256(election.phase()), uint256(Election.Phase.Registration));
    }

    function test_constructor_rejects_a_bad_schedule() public {
        vm.expectRevert(Election.InvalidSchedule.selector);
        _deploy(_args(pkx, pky, regEnd, regEnd, voteStart, voteEnd, N, registrar));
        vm.expectRevert(Election.InvalidSchedule.selector);
        _deploy(_args(pkx, pky, regStart, voteStart + 1, voteStart, voteEnd, N, registrar));
        vm.expectRevert(Election.InvalidSchedule.selector);
        _deploy(_args(pkx, pky, regStart, regEnd, voteEnd, voteEnd, N, registrar));
    }

    function test_constructor_rejects_a_bad_candidate_count() public {
        vm.expectRevert(Election.InvalidCandidateCount.selector);
        _deploy(_args(pkx, pky, regStart, regEnd, voteStart, voteEnd, 1, registrar));
        vm.expectRevert(Election.InvalidCandidateCount.selector);
        _deploy(_args(pkx, pky, regStart, regEnd, voteStart, voteEnd, 33, registrar));
        _deploy(_args(pkx, pky, regStart, regEnd, voteStart, voteEnd, 32, registrar));
    }

    function test_constructor_rejects_a_key_off_the_curve() public {
        vm.expectRevert(Election.InvalidPublicKey.selector);
        _deploy(_args(0, 0, regStart, regEnd, voteStart, voteEnd, N, registrar));
        vm.expectRevert(Election.InvalidPublicKey.selector);
        _deploy(_args(1, 3, regStart, regEnd, voteStart, voteEnd, N, registrar));
    }

    function test_constructor_rejects_a_zero_registrar() public {
        vm.expectRevert(Election.ZeroAddress.selector);
        _deploy(_args(pkx, pky, regStart, regEnd, voteStart, voteEnd, N, address(0)));
    }

    // ---- Registration

    function test_only_the_registrar_registers() public {
        vm.expectRevert(Election.NotRegistrar.selector);
        election.registerVoter(1);
    }

    function test_registration_follows_its_window() public {
        vm.warp(regEnd + 1);
        vm.prank(registrar);
        vm.expectRevert(Election.RegistrationClosed.selector);
        election.registerVoter(1);
    }

    function test_register_adds_members_and_emits() public {
        vm.expectEmit(true, false, false, false, address(election));
        emit Election.VoterRegistered(42);
        vm.prank(registrar);
        election.registerVoter(42);
        _registerAll();
        assertEq(ISemaphoreGroups(address(semaphore)).getMerkleTreeSize(election.semaphoreGroupId()), N + 1);
    }

    // ---- Voting

    function test_accepts_valid_ballots_from_anyone_and_adds_them_up() public {
        _castAll();
        assertEq(election.ballotCount(), N);
        (uint256[] memory c1x, uint256[] memory c1y, uint256[] memory c2x, uint256[] memory c2y) = election.getAggregate();
        for (uint256 slot; slot < N; slot++) {
            Point memory c1;
            Point memory c2;
            for (uint256 i; i < N; i++) {
                Vote memory v = _voteOf(i);
                c1 = SigmaVerifier.add(c1, Point(v.c1x[slot], v.c1y[slot]));
                c2 = SigmaVerifier.add(c2, Point(v.c2x[slot], v.c2y[slot]));
            }
            assertEq(c1x[slot], c1.x);
            assertEq(c1y[slot], c1.y);
            assertEq(c2x[slot], c2.x);
            assertEq(c2y[slot], c2.y);
        }
    }

    function test_emits_the_ballot_with_its_nullifier() public {
        _registerAll();
        vm.warp(voteStart);
        Vote memory v = _voteOf(0);
        vm.expectEmit(true, false, false, true, address(election));
        emit Election.VoteSubmitted(v.semaphore.nullifier, v.c1x, v.c1y, v.c2x, v.c2y, block.timestamp);
        _submit(v);
    }

    function test_rejects_ballots_outside_the_voting_window() public {
        _registerAll();
        Vote memory v = _voteOf(0);
        vm.expectRevert(Election.VotingClosed.selector);
        _submit(v);
        vm.warp(voteEnd + 1);
        vm.expectRevert(Election.VotingClosed.selector);
        _submit(v);
    }

    function test_rejects_a_second_ballot_from_the_same_voter() public {
        _castAll();
        vm.expectRevert(ISemaphore.Semaphore__YouAreUsingTheSameNullifierTwice.selector);
        _submit(_voteOf(0));
    }

    function test_rejects_someone_not_registered() public {
        _castAll();
        vm.expectRevert(ISemaphore.Semaphore__MerkleTreeRootIsNotPartOfTheGroup.selector);
        _submit(_vote(".outsiderVote"));
    }

    function test_rejects_a_changed_ciphertext() public {
        _registerAll();
        vm.warp(voteStart);
        Vote memory v = _voteOf(0);
        v.c2y[1] = v.c1y[1];
        vm.expectRevert(Election.BadMessage.selector);
        _submit(v);
    }

    function test_rejects_another_scope_or_wrong_lengths() public {
        _registerAll();
        vm.warp(voteStart);
        Vote memory v = _voteOf(0);
        v.semaphore.scope = 2;
        vm.expectRevert(Election.BadScope.selector);
        _submit(v);
        v = _voteOf(0);
        SlotProof[] memory two = new SlotProof[](2);
        (two[0], two[1]) = (v.slots[0], v.slots[1]);
        v.slots = two;
        vm.expectRevert(Election.BadArrayLengths.selector);
        _submit(v);
    }

    function test_rejects_a_bad_slot_proof_and_keeps_the_voter_able_to_vote() public {
        _registerAll();
        vm.warp(voteStart);
        Vote memory v = _voteOf(1);
        v.slots[1].b1.z = addmod(v.slots[1].b1.z, 1, R);
        vm.expectRevert(abi.encodeWithSelector(Election.InvalidBallotProof.selector, 1));
        _submit(v);
        _submit(_voteOf(1));
        assertEq(election.ballotCount(), 1);
    }

    function test_rejects_a_bad_sum_proof() public {
        _registerAll();
        vm.warp(voteStart);
        Vote memory v = _voteOf(2);
        v.sum.z = addmod(v.sum.z, 1, R);
        vm.expectRevert(Election.InvalidSumProof.selector);
        _submit(v);
    }

    // ---- Tally

    function test_anyone_publishes_a_proven_tally() public {
        _castAll();
        vm.warp(voteEnd + 1);
        assertEq(uint256(election.phase()), uint256(Election.Phase.Tallying));
        _publish(_tally());

        uint256[] memory counts = election.getFinalTally();
        assertEq(counts.length, N);
        (uint256 a, uint256 b, uint256 c) = (counts[0], counts[1], counts[2]);
        assertEq(a, 1);
        assertEq(b, 2);
        assertEq(c, 0);
        assertEq(election.tallyCid(), "bafkreifixture");
        assertEq(election.tallyPublishedAt(), block.timestamp);
        assertEq(uint256(election.phase()), uint256(Election.Phase.Published));
    }

    function test_rejects_a_tally_before_voting_ends() public {
        _castAll();
        Tally memory t = _tally();
        vm.expectRevert(Election.VotingNotOver.selector);
        _publish(t);
    }

    function test_rejects_a_wrong_count_even_with_valid_proofs() public {
        _castAll();
        vm.warp(voteEnd + 1);
        Tally memory t = _tally();
        (t.counts[0], t.counts[1]) = (2, 1);
        vm.expectRevert(abi.encodeWithSelector(Election.WrongTally.selector, 0));
        _publish(t);
        t.counts[0] = 1 + R;
        vm.expectRevert(abi.encodeWithSelector(Election.WrongTally.selector, 0));
        _publish(t);
    }

    function test_rejects_a_wrong_share() public {
        _castAll();
        vm.warp(voteEnd + 1);
        Tally memory t = _tally();
        t.shares[2] = [uint256(1), uint256(2)];
        vm.expectRevert(abi.encodeWithSelector(Election.InvalidDecryptionProof.selector, 2));
        _publish(t);
    }

    function test_publishes_only_once() public {
        _castAll();
        vm.warp(voteEnd + 1);
        Tally memory t = _tally();
        _publish(t);
        vm.expectRevert(Election.TallyAlreadyPublished.selector);
        _publish(t);
    }

    // With no ballot, every total is the empty sum and the only valid count is zero.
    function test_publishes_an_election_without_ballots() public {
        vm.warp(voteEnd + 1);
        uint256 sk = vm.parseJsonUint(vm.readFile("../crypto/vectors/vectors-v1.json"), ".keypair.sk");
        Tally memory t;
        t.counts = new uint256[](N);
        t.shares = new uint256[2][](N);
        t.proofs = new CpProof[](N);
        for (uint256 i; i < N; i++) {
            t.proofs[i] = _proveEmptyDecryption(i, sk, 1234 + i);
        }
        _publish(t);
        assertEq(election.getFinalTally().length, N);
    }

    function _proveEmptyDecryption(uint256 candidate, uint256 sk, uint256 rho) private view returns (CpProof memory p) {
        Point memory a1 = SigmaVerifier.mul(SigmaVerifier.generator(), rho);
        uint256 c = uint256(
            keccak256(
                abi.encodePacked(
                    keccak256("EVOTE/BN254/DEC/v1"),
                    SigmaVerifier.context(block.chainid, address(election), 1),
                    candidate,
                    pkx,
                    pky,
                    new uint256[](6),
                    a1.x,
                    a1.y,
                    uint256(0),
                    uint256(0)
                )
            )
        ) % R;
        p = CpProof(a1.x, a1.y, 0, 0, c, addmod(rho, mulmod(c, sk, R), R));
    }
}
