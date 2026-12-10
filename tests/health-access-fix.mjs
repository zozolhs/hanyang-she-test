import {verifyAccessFix} from './health-access-fix-verify.mjs';
const {old,actual}=verifyAccessFix();console.log('HEALTH_ACCESS_FIX',JSON.stringify({exactAllowlist:true,netBytes:Buffer.byteLength(actual)-Buffer.byteLength(old)}));
