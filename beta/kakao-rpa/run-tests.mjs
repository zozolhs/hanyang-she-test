import * as api from "./core.mjs";
import {runTests} from "./tests.mjs";
console.log("RPA beta PASS",runTests(api));

import './identity-tests.mjs';

import './roster-request-tests.mjs';

import './employment-tests.mjs';

import './ingress-tests.mjs';
