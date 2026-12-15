import { web3Adapter } from '@abichain/adapter-web3';
import { runConformance } from '../src/suite.js';

runConformance('web3.js v1', web3Adapter);
