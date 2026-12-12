import test from 'node:test'
import assert from 'node:assert/strict'
import { studioPaymentReturn } from '../src/utils/studioPaymentReturn.ts'
test('only a valid local Studio payment destination survives OAuth', () => {
 const target='/bsc/studio-privy-checkout?order='+'a'.repeat(32)+'&studioAccount=17'
 assert.equal(studioPaymentReturn(target),target)
 for(const value of [undefined,'https://evil.test'+target,'/bsc/commerce/old',target+'&next=https://evil.test',target+'#bad',target.replace('17','0')]) {
   const result=studioPaymentReturn(value)
   if(value===target+'&next=https://evil.test') assert.equal(result,target)
   else assert.equal(result,null)
 }
})
