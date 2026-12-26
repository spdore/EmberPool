import { chromium } from 'playwright-core'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']})
try {
const page=await browser.newPage({viewport:{width:1366,height:768}})
page.on('pageerror', e=>console.log(e.message))
const response=page.waitForResponse(r=>r.url().includes('bundle.js'),{timeout:90000})
await page.goto('http://127.0.0.1:8080/',{waitUntil:'commit',timeout:60000})
const js=await response
const hash=createHash('sha256').update(await js.body()).digest('hex').slice(0,16)
console.log(js.url(),hash)
assert.ok(js.url().endsWith(hash))
await page.waitForSelector('#solo:visible',{timeout:300000})
await page.click('#solo');await page.click('#eight')
await page.keyboard.press('v')
await page.click('#chalk')
await page.waitForTimeout(2600)
console.log(await page.locator('#chalk').getAttribute('title'))
await page.screenshot({path:'online/guide-'+hash+'.png'})
}finally{await browser.close()}
