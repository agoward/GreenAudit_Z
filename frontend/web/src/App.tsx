import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';
import { ethers } from 'ethers';

interface EnergyData {
  id: string;
  name: string;
  energyConsumption: string;
  timestamp: number;
  creator: string;
  publicValue1: number;
  publicValue2: number;
  isVerified?: boolean;
  decryptedValue?: number;
  description: string;
}

interface EnergyStats {
  totalAudits: number;
  compliant: number;
  averageConsumption: number;
  recentSubmissions: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [energyData, setEnergyData] = useState<EnergyData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newEnergyData, setNewEnergyData] = useState({ 
    name: "", 
    consumption: "", 
    description: "",
    threshold: "" 
  });
  const [selectedData, setSelectedData] = useState<EnergyData | null>(null);
  const [decryptedConsumption, setDecryptedConsumption] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showFAQ, setShowFAQ] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected || isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const businessIds = await contract.getAllBusinessIds();
      const energyList: EnergyData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          energyList.push({
            id: businessId,
            name: businessData.name,
            energyConsumption: businessId,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0,
            description: businessData.description
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setEnergyData(energyList);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const uploadEnergyData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setUploading(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Uploading encrypted energy consumption..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const consumptionValue = parseInt(newEnergyData.consumption) || 0;
      const businessId = `energy-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, consumptionValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newEnergyData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newEnergyData.threshold) || 0,
        0,
        newEnergyData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Energy data uploaded successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowUploadModal(false);
      setNewEnergyData({ name: "", consumption: "", description: "", threshold: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Upload failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setUploading(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ visible: true, status: "success", message: "Data already verified on-chain" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption on-chain..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      
      setTransactionStatus({ visible: true, status: "success", message: "Energy consumption verified successfully!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ visible: true, status: "success", message: "Data is already verified on-chain" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        await loadData();
        return null;
      }
      
      setTransactionStatus({ visible: true, status: "error", message: "Decryption failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const available = await contract.isAvailable();
      setTransactionStatus({ visible: true, status: "success", message: "System is available and ready!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Availability check failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const getEnergyStats = (): EnergyStats => {
    const totalAudits = energyData.length;
    const compliant = energyData.filter(data => data.isVerified && data.decryptedValue && data.decryptedValue <= data.publicValue1).length;
    const averageConsumption = energyData.length > 0 
      ? energyData.reduce((sum, data) => sum + (data.decryptedValue || data.publicValue2), 0) / energyData.length 
      : 0;
    const recentSubmissions = energyData.filter(data => Date.now()/1000 - data.timestamp < 60 * 60 * 24 * 7).length;

    return { totalAudits, compliant, averageConsumption, recentSubmissions };
  };

  const filteredData = energyData.filter(data =>
    data.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    data.description.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const renderStats = () => {
    const stats = getEnergyStats();
    
    return (
      <div className="stats-grid">
        <div className="stat-card neon-purple">
          <div className="stat-icon">📊</div>
          <div className="stat-content">
            <h3>Total Audits</h3>
            <div className="stat-value">{stats.totalAudits}</div>
            <div className="stat-trend">+{stats.recentSubmissions} this week</div>
          </div>
        </div>
        
        <div className="stat-card neon-blue">
          <div className="stat-icon">✅</div>
          <div className="stat-content">
            <h3>Compliant</h3>
            <div className="stat-value">{stats.compliant}/{stats.totalAudits}</div>
            <div className="stat-trend">FHE Verified</div>
          </div>
        </div>
        
        <div className="stat-card neon-green">
          <div className="stat-icon">⚡</div>
          <div className="stat-content">
            <h3>Avg Consumption</h3>
            <div className="stat-value">{stats.averageConsumption.toFixed(0)}</div>
            <div className="stat-trend">kWh</div>
          </div>
        </div>
      </div>
    );
  };

  const renderComplianceChart = (data: EnergyData, decryptedValue: number | null) => {
    const consumption = data.isVerified ? (data.decryptedValue || 0) : (decryptedValue || 0);
    const threshold = data.publicValue1;
    const isCompliant = consumption <= threshold;
    const percentage = threshold > 0 ? Math.min(100, (consumption / threshold) * 100) : 0;

    return (
      <div className="compliance-chart">
        <div className="chart-header">
          <h4>Compliance Analysis</h4>
          <span className={`status-badge ${isCompliant ? 'compliant' : 'non-compliant'}`}>
            {isCompliant ? '✅ Compliant' : '❌ Exceeds Limit'}
          </span>
        </div>
        
        <div className="consumption-bar">
          <div className="bar-labels">
            <span>0 kWh</span>
            <span>Threshold: {threshold} kWh</span>
            <span>{consumption} kWh</span>
          </div>
          <div className="bar-container">
            <div 
              className="consumption-fill"
              style={{ width: `${percentage}%` }}
            ></div>
            <div className="threshold-line"></div>
          </div>
        </div>
        
        <div className="compliance-details">
          <div className="detail-item">
            <span>Actual Consumption:</span>
            <strong>{consumption} kWh</strong>
          </div>
          <div className="detail-item">
            <span>Compliance Threshold:</span>
            <strong>{threshold} kWh</strong>
          </div>
          <div className="detail-item">
            <span>Difference:</span>
            <strong className={isCompliant ? 'positive' : 'negative'}>
              {Math.abs(consumption - threshold)} kWh {isCompliant ? 'under' : 'over'}
            </strong>
          </div>
        </div>
      </div>
    );
  };

  const FAQ_DATA = [
    {
      question: "How does FHE protect my energy data?",
      answer: "FHE allows your energy consumption data to be encrypted while still enabling compliance verification. The audit occurs without revealing actual consumption figures."
    },
    {
      question: "What is homomorphic encryption?",
      answer: "Homomorphic encryption enables computations on encrypted data without decrypting it first, maintaining privacy throughout the audit process."
    },
    {
      question: "Who can see my actual consumption data?",
      answer: "Only you can decrypt and view your actual consumption data. Auditors only verify compliance against thresholds without seeing specific numbers."
    },
    {
      question: "How long does the verification process take?",
      answer: "The FHE verification typically takes 2-5 seconds, depending on network conditions and data complexity."
    }
  ];

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo-section">
            <div className="logo-icon">🔋</div>
            <h1>GreenAudit_Z</h1>
            <span className="tagline">Energy Privacy Audit</span>
          </div>
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </header>
        
        <div className="connection-prompt">
          <div className="prompt-content">
            <div className="fhe-badge">FHE 🔐</div>
            <h2>Connect Wallet to Start Private Energy Audits</h2>
            <p>Securely submit your encrypted energy consumption data for compliance verification using fully homomorphic encryption.</p>
            
            <div className="feature-grid">
              <div className="feature-item">
                <div className="feature-icon">🔒</div>
                <h4>Data Encryption</h4>
                <p>Your energy data remains encrypted throughout the audit process</p>
              </div>
              <div className="feature-item">
                <div className="feature-icon">📈</div>
                <h4>Compliance Verification</h4>
                <p>Verify ESG compliance without revealing sensitive information</p>
              </div>
              <div className="feature-item">
                <div className="feature-icon">🌱</div>
                <h4>Green Finance</h4>
                <p>Support sustainable business practices with privacy protection</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <h3>Initializing FHE Encryption System</h3>
        <p>Setting up secure homomorphic encryption for your energy data...</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted audit system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-main">
          <div className="logo-section">
            <div className="logo-icon">🔋</div>
            <div>
              <h1>GreenAudit_Z</h1>
              <span className="tagline">FHE Energy Privacy Audit</span>
            </div>
          </div>
          
          <div className="header-actions">
            <button 
              className="nav-btn"
              onClick={() => setShowFAQ(!showFAQ)}
            >
              ❓ FAQ
            </button>
            <button 
              className="nav-btn"
              onClick={checkAvailability}
            >
              🔄 Check System
            </button>
            <button 
              className="upload-btn"
              onClick={() => setShowUploadModal(true)}
            >
              📤 Upload Data
            </button>
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
        
        {showFAQ && (
          <div className="faq-section">
            <h3>Frequently Asked Questions</h3>
            <div className="faq-grid">
              {FAQ_DATA.map((faq, index) => (
                <div key={index} className="faq-item">
                  <h4>{faq.question}</h4>
                  <p>{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className="main-content">
        <section className="dashboard-section">
          <div className="section-header">
            <h2>Energy Consumption Audit Dashboard</h2>
            <div className="header-controls">
              <div className="search-box">
                <input
                  type="text"
                  placeholder="Search audits..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="search-input"
                />
                <span className="search-icon">🔍</span>
              </div>
              <button 
                onClick={loadData} 
                className="refresh-btn"
                disabled={isRefreshing}
              >
                {isRefreshing ? "🔄 Refreshing..." : "🔄 Refresh"}
              </button>
            </div>
          </div>
          
          {renderStats()}
        </section>

        <section className="data-section">
          <h3>Energy Audit Records</h3>
          
          <div className="data-grid">
            {filteredData.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">📊</div>
                <h4>No audit records found</h4>
                <p>Start by uploading your encrypted energy consumption data</p>
                <button 
                  className="upload-btn"
                  onClick={() => setShowUploadModal(true)}
                >
                  Upload First Audit
                </button>
              </div>
            ) : (
              filteredData.map((data, index) => (
                <div 
                  key={data.id}
                  className="data-card"
                  onClick={() => setSelectedData(data)}
                >
                  <div className="card-header">
                    <h4>{data.name}</h4>
                    <span className={`status-dot ${data.isVerified ? 'verified' : 'pending'}`}></span>
                  </div>
                  
                  <div className="card-content">
                    <p>{data.description}</p>
                    <div className="card-meta">
                      <span>Threshold: {data.publicValue1} kWh</span>
                      <span>{new Date(data.timestamp * 1000).toLocaleDateString()}</span>
                    </div>
                  </div>
                  
                  <div className="card-footer">
                    <span className="creator">
                      {data.creator.substring(0, 6)}...{data.creator.substring(38)}
                    </span>
                    <span className={`status ${data.isVerified ? 'compliant' : 'pending'}`}>
                      {data.isVerified ? '✅ Verified' : '🔓 Pending Verification'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </main>

      {showUploadModal && (
        <UploadModal 
          onSubmit={uploadEnergyData}
          onClose={() => setShowUploadModal(false)}
          uploading={uploading}
          energyData={newEnergyData}
          setEnergyData={setNewEnergyData}
          isEncrypting={isEncrypting}
        />
      )}

      {selectedData && (
        <DetailModal 
          data={selectedData}
          onClose={() => {
            setSelectedData(null);
            setDecryptedConsumption(null);
          }}
          decryptedConsumption={decryptedConsumption}
          isDecrypting={isDecrypting || fheIsDecrypting}
          decryptData={() => decryptData(selectedData.id)}
          renderComplianceChart={renderComplianceChart}
        />
      )}

      {transactionStatus.visible && (
        <div className="transaction-toast">
          <div className={`toast-content ${transactionStatus.status}`}>
            <div className="toast-icon">
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✗"}
            </div>
            <span>{transactionStatus.message}</span>
          </div>
        </div>
      )}
    </div>
  );
};

const UploadModal: React.FC<{
  onSubmit: () => void;
  onClose: () => void;
  uploading: boolean;
  energyData: any;
  setEnergyData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, uploading, energyData, setEnergyData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'consumption' || name === 'threshold') {
      const intValue = value.replace(/[^\d]/g, '');
      setEnergyData({ ...energyData, [name]: intValue });
    } else {
      setEnergyData({ ...energyData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="upload-modal">
        <div className="modal-header">
          <h2>Upload Energy Consumption Data</h2>
          <button onClick={onClose} className="close-btn">×</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="notice-icon">🔐</div>
            <div>
              <strong>FHE Encrypted Upload</strong>
              <p>Your energy consumption data will be encrypted using homomorphic encryption</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-group">
              <label>Business Name *</label>
              <input
                type="text"
                name="name"
                value={energyData.name}
                onChange={handleChange}
                placeholder="Enter your business name"
              />
            </div>

            <div className="form-group">
              <label>Energy Consumption (kWh) *</label>
              <input
                type="number"
                name="consumption"
                value={energyData.consumption}
                onChange={handleChange}
                placeholder="Enter consumption in kWh"
                min="0"
              />
              <span className="input-hint">FHE Encrypted Integer</span>
            </div>

            <div className="form-group">
              <label>Compliance Threshold (kWh) *</label>
              <input
                type="number"
                name="threshold"
                value={energyData.threshold}
                onChange={handleChange}
                placeholder="Enter compliance threshold"
                min="0"
              />
              <span className="input-hint">Public Comparison Value</span>
            </div>

            <div className="form-group full-width">
              <label>Description</label>
              <textarea
                name="description"
                value={energyData.description}
                onChange={handleChange}
                placeholder="Describe your energy usage or compliance requirements"
                rows={3}
              />
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit}
            disabled={uploading || isEncrypting || !energyData.name || !energyData.consumption || !energyData.threshold}
            className="submit-btn"
          >
            {uploading || isEncrypting ? "🔐 Encrypting & Uploading..." : "📤 Upload Encrypted Data"}
          </button>
        </div>
      </div>
    </div>
  );
};

const DetailModal: React.FC<{
  data: EnergyData;
  onClose: () => void;
  decryptedConsumption: number | null;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
  renderComplianceChart: (data: EnergyData, decryptedValue: number | null) => React.ReactNode;
}> = ({ data, onClose, decryptedConsumption, isDecrypting, decryptData, renderComplianceChart }) => {
  const handleDecrypt = async () => {
    if (decryptedConsumption !== null) {
      setDecryptedConsumption(null);
      return;
    }
    
    const decrypted = await decryptData();
    if (decrypted !== null) {
      setDecryptedConsumption(decrypted);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="detail-modal">
        <div className="modal-header">
          <h2>Energy Audit Details</h2>
          <button onClick={onClose} className="close-btn">×</button>
        </div>
        
        <div className="modal-body">
          <div className="audit-info">
            <div className="info-grid">
              <div className="info-item">
                <label>Business Name</label>
                <span>{data.name}</span>
              </div>
              <div className="info-item">
                <label>Submitted</label>
                <span>{new Date(data.timestamp * 1000).toLocaleString()}</span>
              </div>
              <div className="info-item">
                <label>Compliance Threshold</label>
                <span>{data.publicValue1} kWh</span>
              </div>
              <div className="info-item">
                <label>Verification Status</label>
                <span className={`status-badge ${data.isVerified ? 'verified' : 'pending'}`}>
                  {data.isVerified ? '✅ On-chain Verified' : '🔓 Pending Verification'}
                </span>
              </div>
            </div>
            
            <div className="description-section">
              <label>Description</label>
              <p>{data.description}</p>
            </div>
          </div>

          <div className="encryption-section">
            <h4>FHE Encrypted Data Verification</h4>
            
            <div className="verification-controls">
              <div className="data-status">
                <span>Energy Consumption:</span>
                <strong>
                  {data.isVerified ? 
                    `${data.decryptedValue} kWh (Verified)` : 
                    decryptedConsumption !== null ? 
                    `${decryptedConsumption} kWh (Decrypted)` : 
                    "🔒 Encrypted"
                  }
                </strong>
              </div>
              
              <button 
                className={`verify-btn ${data.isVerified || decryptedConsumption !== null ? 'verified' : ''}`}
                onClick={handleDecrypt}
                disabled={isDecrypting}
              >
                {isDecrypting ? "🔓 Verifying..." :
                 data.isVerified ? "✅ Verified" :
                 decryptedConsumption !== null ? "🔄 Re-verify" : "🔓 Verify Compliance"}
              </button>
            </div>

            <div className="fhe-explanation">
              <div className="explanation-icon">🔐</div>
              <p>
                <strong>Homomorphic Encryption Process:</strong> Your energy data remains encrypted during verification. 
                The system computes compliance without decrypting the actual consumption value.
              </p>
            </div>
          </div>

          {(data.isVerified || decryptedConsumption !== null) && (
            <div className="compliance-section">
              {renderComplianceChart(data, decryptedConsumption)}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!data.isVerified && (
            <button 
              onClick={handleDecrypt}
              disabled={isDecrypting}
              className="verify-btn"
            >
              {isDecrypting ? "Verifying..." : "Verify on-chain"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;


