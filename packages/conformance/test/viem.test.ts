import { viemAdapter } from '@abichain/adapter-viem';
import { runConformance } from '../src/suite.js';

runConformance('viem', viemAdapter);
