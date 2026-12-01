import {
    generateTotp,
    verifyTotp,
} from "../src/helpers/index.js";

const code = generateTotp();

console.log("Generated code:", code);
console.log("Verification result:", verifyTotp(code));