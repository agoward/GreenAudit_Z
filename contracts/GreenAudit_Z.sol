pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract PrivateEnergyAudit is ZamaEthereumConfig {
    struct EnergyReport {
        string companyName;
        euint32 encryptedConsumption;
        uint256 publicThreshold;
        string facilityType;
        address submitter;
        uint256 submissionTime;
        uint32 decryptedConsumption;
        bool isCompliant;
    }

    mapping(string => EnergyReport) public energyReports;
    string[] public reportIds;

    event ReportSubmitted(string indexed reportId, address indexed submitter);
    event ComplianceVerified(string indexed reportId, bool isCompliant);

    constructor() ZamaEthereumConfig() {
        // Initialize contract with Zama configuration
    }

    function submitEnergyReport(
        string calldata reportId,
        string calldata companyName,
        externalEuint32 encryptedConsumption,
        bytes calldata encryptionProof,
        uint256 publicThreshold,
        string calldata facilityType
    ) external {
        require(bytes(energyReports[reportId].companyName).length == 0, "Report ID already exists");

        require(FHE.isInitialized(FHE.fromExternal(encryptedConsumption, encryptionProof)), "Invalid encrypted data");

        energyReports[reportId] = EnergyReport({
            companyName: companyName,
            encryptedConsumption: FHE.fromExternal(encryptedConsumption, encryptionProof),
            publicThreshold: publicThreshold,
            facilityType: facilityType,
            submitter: msg.sender,
            submissionTime: block.timestamp,
            decryptedConsumption: 0,
            isCompliant: false
        });

        FHE.allowThis(energyReports[reportId].encryptedConsumption);
        FHE.makePubliclyDecryptable(energyReports[reportId].encryptedConsumption);

        reportIds.push(reportId);

        emit ReportSubmitted(reportId, msg.sender);
    }

    function verifyCompliance(
        string calldata reportId,
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(energyReports[reportId].companyName).length > 0, "Report does not exist");
        require(!energyReports[reportId].isCompliant, "Compliance already verified");

        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(energyReports[reportId].encryptedConsumption);

        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);

        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        energyReports[reportId].decryptedConsumption = decodedValue;
        energyReports[reportId].isCompliant = decodedValue <= energyReports[reportId].publicThreshold;

        emit ComplianceVerified(reportId, energyReports[reportId].isCompliant);
    }

    function getEncryptedConsumption(string calldata reportId) external view returns (euint32) {
        require(bytes(energyReports[reportId].companyName).length > 0, "Report does not exist");
        return energyReports[reportId].encryptedConsumption;
    }

    function getEnergyReport(string calldata reportId) external view returns (
        string memory companyName,
        uint256 publicThreshold,
        string memory facilityType,
        address submitter,
        uint256 submissionTime,
        bool isCompliant,
        uint32 decryptedConsumption
    ) {
        require(bytes(energyReports[reportId].companyName).length > 0, "Report does not exist");
        EnergyReport storage report = energyReports[reportId];

        return (
            report.companyName,
            report.publicThreshold,
            report.facilityType,
            report.submitter,
            report.submissionTime,
            report.isCompliant,
            report.decryptedConsumption
        );
    }

    function getAllReportIds() external view returns (string[] memory) {
        return reportIds;
    }

    function isOperational() public pure returns (bool) {
        return true;
    }
}


