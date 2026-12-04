// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {CascadeScript} from "./CascadeScript.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

/// @notice Seeds the demo ecosystem on a fresh deployment:
///         Library A, Project B (2 maintainers, 1-of-2), Project C; dependencies A→B, A→C; USDC for B and C;
///         B#1 (if SEED_CREATE_B1, default true) and C#1: WHEN B#1 EXECUTED → MATCH_CLAIMANT 250 USDC.
/// @dev If SEED_CREATE_B1=false, C#1 is created first and subscribes to the NEXT commitment id, so B#1 must be
///      the next commitment created (live in the demo). Writes shared/addresses/<chainId>.seed.json.
contract Seed is CascadeScript {
    uint256 internal constant B1_AMOUNT = 500 * USDC;
    uint256 internal constant C1_AMOUNT = 250 * USDC;
    uint256 internal constant FAUCET = 10_000 * USDC;

    Deployment internal d;
    SeedInfo internal s;
    uint256 internal deployerPk;
    uint256 internal bPk;
    uint256 internal cPk;
    address internal aMaint;
    address internal bMaint;
    address internal bMaint2;
    address internal cMaint;
    string internal repoA;
    string internal repoB;
    string internal repoC;

    function run() external returns (SeedInfo memory) {
        _loadConfig();
        _registerProjects();
        _seedProjectB();
        _seedProjectC();
        _writeSeed();
        _log();
        return s;
    }

    function _loadConfig() private {
        d = _loadDeployment();
        deployerPk = _key("DEPLOYER_PRIVATE_KEY", ANVIL_0);
        bPk = _key("B_MAINTAINER_PRIVATE_KEY", ANVIL_3);
        cPk = _key("C_MAINTAINER_PRIVATE_KEY", ANVIL_5);
        aMaint = vm.addr(_key("A_MAINTAINER_PRIVATE_KEY", ANVIL_6));
        bMaint = vm.addr(bPk);
        bMaint2 = _addr("B_MAINTAINER_2", ANVIL_7_ADDR);
        cMaint = vm.addr(cPk);
        repoA = _str("REPO_A_URL", "https://github.com/cascade-demo/library-a");
        repoB = _str("REPO_B_URL", "https://github.com/cascade-demo/project-b");
        repoC = _str("REPO_C_URL", "https://github.com/cascade-demo/project-c");
        s.b1Created = vm.envOr("SEED_CREATE_B1", true);

        require(
            d.registry.projectIdByRepo(repoA) == 0, "Seed: this deployment is already seeded. Redeploy first for a fresh run."
        );

        uint256 base = d.engine.commitmentCount();
        (s.b1, s.c1) = s.b1Created ? (base + 1, base + 2) : (base + 2, base + 1);
    }

    /// @dev Projects + faucet. The deployer pays gas; registration is permissionless.
    function _registerProjects() private {
        address[] memory am = new address[](1);
        am[0] = aMaint;
        address[] memory bm = new address[](2);
        bm[0] = bMaint;
        bm[1] = bMaint2;
        address[] memory cm = new address[](1);
        cm[0] = cMaint;

        vm.startBroadcast(deployerPk);
        s.libraryA = d.registry.registerProject("Library A", repoA, am, 1);
        s.projectB = d.registry.registerProject("Project B", repoB, bm, 1);
        s.projectC = d.registry.registerProject("Project C", repoC, cm, 1);
        d.usdc.mint(bMaint, FAUCET);
        d.usdc.mint(cMaint, FAUCET);
        if (!_isAnvil()) _topUpGas();
        vm.stopBroadcast();
    }

    /// @dev Project B depends on A and (optionally) arms B#1.
    function _seedProjectB() private {
        vm.startBroadcast(bPk);
        d.registry.addDependency(s.projectB, s.libraryA);
        if (s.b1Created) {
            (T.Trigger memory t, T.Condition memory c, T.Action memory a) = _b1Args(s.libraryA);
            d.usdc.approve(address(d.engine), B1_AMOUNT);
            require(d.engine.createCommitment(s.projectB, t, c, a, B1_AMOUNT) == s.b1, "Seed: unexpected B#1 id");
        }
        vm.stopBroadcast();
    }

    /// @dev Project C depends on A and arms C#1, reacting to B#1's execution.
    function _seedProjectC() private {
        vm.startBroadcast(cPk);
        d.registry.addDependency(s.projectC, s.libraryA);
        (T.Trigger memory t, T.Condition memory c, T.Action memory a) = _c1Args(s.b1);
        d.usdc.approve(address(d.engine), C1_AMOUNT);
        require(d.engine.createCommitment(s.projectC, t, c, a, C1_AMOUNT) == s.c1, "Seed: unexpected C#1 id");
        vm.stopBroadcast();
    }

    function _writeSeed() private {
        string memory k = "seed";
        vm.serializeUint(k, "libraryA", s.libraryA);
        vm.serializeUint(k, "projectB", s.projectB);
        vm.serializeUint(k, "projectC", s.projectC);
        vm.serializeUint(k, "b1", s.b1);
        vm.serializeUint(k, "c1", s.c1);
        string memory json = vm.serializeBool(k, "b1Created", s.b1Created);
        vm.writeJson(json, _seedPath());
    }

    function _log() private view {
        console2.log("== Cascade seeded ==");
        console2.log("Library A  id", s.libraryA, repoA);
        console2.log("Project B  id", s.projectB, repoB);
        console2.log("Project C  id", s.projectC, repoC);
        console2.log("Edges: A -> B, A -> C");
        if (s.b1Created) {
            console2.log("B#1 id", s.b1, ": WHEN A CRITICAL_RELEASE (>= HIGH) -> RELEASE_BOUNTY", _fmt(B1_AMOUNT));
        } else {
            console2.log("B#1 NOT created. It MUST be the next commitment, expected id", s.b1);
        }
        console2.log("C#1 id", s.c1, ": WHEN B#1 EXECUTED -> MATCH_CLAIMANT", _fmt(C1_AMOUNT));
        console2.log("Engine escrow:", _fmt(d.usdc.balanceOf(address(d.engine))));
        console2.log("Seed info written to", _seedPath());
    }

    /// @dev Non-Anvil only: the deployer forwards a little ETH to demo wallets (incl. relayer) that are low on gas.
    function _topUpGas() private {
        uint256 target = vm.envOr("SEED_ETH_TOPUP_WEI", uint256(0.02 ether));
        address[5] memory who =
            [bMaint, cMaint, aMaint, _optionalAddr("CONTRIBUTOR_PRIVATE_KEY"), _optionalAddr("RELAYER_PRIVATE_KEY")];
        for (uint256 i; i < who.length; ++i) {
            if (who[i] != address(0) && who[i].balance < target) {
                payable(who[i]).transfer(target - who[i].balance);
            }
        }
    }

    function _optionalAddr(string memory keyName) private view returns (address) {
        uint256 pk = vm.envOr(keyName, uint256(0));
        if (pk == 0) return address(0);
        _requireNotDevAccount(keyName, vm.addr(pk));
        return vm.addr(pk);
    }
}
