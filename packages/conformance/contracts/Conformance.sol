// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Contrato sintético da suíte de conformidade: uma função por categoria de tipo da ABI.
contract Conformance {
    enum Status { None, Active, Closed }

    struct Inner {
        uint8 level;
        bytes4 tag;
    }

    struct Item {
        address owner;
        uint256 amount;
        Inner inner;
        uint256[] values;
    }

    address public owner;
    uint256 public counter;
    uint256 public initialValue;
    address public lastAddress;

    constructor(uint256 start) payable {
        owner = msg.sender;
        counter = start;
        initialValue = msg.value;
    }

    // ---- escalares ----
    function getUint() external pure returns (uint256) { return 10 ** 30; }
    function getSmallUint() external pure returns (uint8) { return 255; }
    function getInt() external pure returns (int256) { return -5; }
    function getSmallInt() external pure returns (int8) { return -128; }
    function getAddress() external pure returns (address) { return 0x5B38Da6a701c568545dCfcB03FcB875f56beddC4; }
    function getBool() external pure returns (bool) { return true; }
    function getString() external pure returns (string memory) { return "hello"; }
    function getBytes() external pure returns (bytes memory) { return hex"DEADBEEF"; }
    function getBytes32() external pure returns (bytes32) { return keccak256("conformance"); }
    function getBytes4() external pure returns (bytes4) { return 0xABCDEF01; }
    function getEnum() external pure returns (Status) { return Status.Closed; }

    // ---- arrays ----
    function getUintArray() external pure returns (uint256[] memory a) {
        a = new uint256[](3);
        a[0] = 1; a[1] = 2; a[2] = 3;
    }
    function getFixedArray() external pure returns (address[2] memory a) {
        a[0] = 0x5B38Da6a701c568545dCfcB03FcB875f56beddC4;
        a[1] = 0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2;
    }
    function getEmptyArray() external pure returns (uint256[] memory) { return new uint256[](0); }

    // ---- várias saídas ----
    function getNamedOutputs() external pure returns (uint112 reserve0, uint112 reserve1) { return (100, 200); }
    function getUnnamedOutputs() external pure returns (uint256, bool) { return (7, true); }
    function getMixedOutputs() external pure returns (uint256 total, bool) { return (9, false); }

    // ---- tuples ----
    function getItem() public pure returns (Item memory item) {
        item.owner = 0x5B38Da6a701c568545dCfcB03FcB875f56beddC4;
        item.amount = 42;
        item.inner = Inner(3, 0x01020304);
        item.values = new uint256[](2);
        item.values[0] = 10; item.values[1] = 20;
    }
    function getItems() external pure returns (Item[] memory items) {
        items = new Item[](2);
        items[0] = getItem();
        items[1] = getItem();
        items[1].amount = 43;
    }

    // ---- entradas (eco) ----
    function echo(uint256 a, int256 b, address c, bytes32 d, string calldata e, bool f)
        external pure returns (uint256, int256, address, bytes32, string memory, bool)
    {
        return (a, b, c, d, e, f);
    }
    function echoItem(Item calldata item) external pure returns (Item memory) { return item; }
    function echoBytes(bytes calldata data) external pure returns (bytes memory) { return data; }

    function noOutput() external pure {}

    // ---- sobrecargas ----
    function mint(address) external { counter += 1; }
    function mint(address, uint256 amount) external { counter += amount; }
    function set(uint256 v) external { counter = v; }
    function set(address a) external { lastAddress = a; }

    // ---- transações ----
    function increment() external { counter += 1; }
    function deposit() external payable {}
    function contractBalance() external view returns (uint256) { return address(this).balance; }

    // ---- reverts ----
    function failWithReason() external { require(counter == type(uint256).max, "Only owner"); counter += 1; }
    function failWithoutReason() external { require(counter == type(uint256).max); counter += 1; }
    function readRevert() external pure returns (uint256) { revert("Read failed"); }
}
