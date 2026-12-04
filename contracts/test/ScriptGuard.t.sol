// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CascadeScript} from "../script/CascadeScript.sol";

contract GuardHarness is CascadeScript {
    function key(string memory name, uint256 anvilDefault) external view returns (uint256) {
        return _key(name, anvilDefault);
    }

    function addr(string memory name, address anvilDefault) external view returns (address) {
        return _addr(name, anvilDefault);
    }
}

/// @notice The deploy/seed scripts must never sign with, or register, Anvil's public dev accounts off chain 31337.
contract ScriptGuardTest is Test {
    GuardHarness internal h;
    string internal constant ANVIL_0_HEX = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

    function setUp() public {
        h = new GuardHarness();
    }

    function test_anvil_fallsBackToDevDefaults() public {
        vm.chainId(31337);
        assertEq(h.key("CASCADE_GUARD_UNSET_1", 0xabc), 0xabc);
        assertEq(h.addr("CASCADE_GUARD_UNSET_2", address(0xbeef)), address(0xbeef));
    }

    function test_offAnvil_rejectsDevKey() public {
        vm.chainId(11155111);
        vm.setEnv("CASCADE_GUARD_KEY_DEV", ANVIL_0_HEX);
        vm.expectRevert(bytes("CASCADE_GUARD_KEY_DEV is an Anvil PUBLIC dev account: never use it off chain 31337"));
        h.key("CASCADE_GUARD_KEY_DEV", 0);
    }

    function test_offAnvil_rejectsDevAddress() public {
        vm.chainId(11155111);
        vm.setEnv("CASCADE_GUARD_ADDR_DEV", "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955");
        vm.expectRevert(bytes("CASCADE_GUARD_ADDR_DEV is an Anvil PUBLIC dev account: never use it off chain 31337"));
        h.addr("CASCADE_GUARD_ADDR_DEV", address(0));
    }

    function test_offAnvil_acceptsFreshKey() public {
        vm.chainId(11155111);
        uint256 fresh = uint256(keccak256("cascade fresh test key"));
        vm.setEnv("CASCADE_GUARD_KEY_OK", vm.toString(bytes32(fresh)));
        assertEq(h.key("CASCADE_GUARD_KEY_OK", 0), fresh);
    }

    function test_offAnvil_requiresEnv() public {
        vm.chainId(11155111);
        vm.expectRevert();
        h.key("CASCADE_GUARD_UNSET_3", 0xabc);
    }
}
