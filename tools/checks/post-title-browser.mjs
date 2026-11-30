/** Built frontend with mocked API; no remote posts are written. */
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { existsSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
const require=createRequire(import.meta.url)
const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||(existsSync(bundled)?bundled:'playwright'))
const browserRoot=join(homedir(),'AppData/Local/ms-playwright')
const installed=readdirSync(browserRoot).filter(name=>/^chromium-/.test(name)).sort().reverse()[0]
const origin='http://127.0.0.1:5194'
const dev=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5194','--strictPort'],{cwd:'app',windowsHide:true,stdio:'ignore'})
const user={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',displayName:'标题测试',role:'student'}
const placeId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', postId='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const oldId='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const photoId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const body='第一句话写得比较长，它只是正文，并不是用户为这篇帖子填写的标题。'.repeat(5)
const title='图书馆窗边的落日'
let browser
try{
  for(let i=0;i<40;i++){try{if((await fetch(origin)).ok)break}catch{}await new Promise(resolve=>setTimeout(resolve,250))}
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||join(browserRoot,installed,'chrome-win64/chrome.exe')})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  await page.addInitScript(user=>localStorage.setItem('campus.demo.session.v1',JSON.stringify({token:'title-test',expiresAt:new Date(Date.now()+3600000).toISOString(),user})),user)
  const submitted=[]
  const post={id:postId,title,body,author:user.displayName,authorId:user.id,place:'图书馆',placeId,createdAt:new Date().toISOString(),images:[],likeCount:0,commentCount:0,favoriteCount:0,likedByMe:false,favoritedByMe:false,allowAnonymousComments:true}
  const old={...post,id:oldId,title:null,body:'没有自定义标题的旧帖子'}
  const photoPost={...post,id:photoId,title:'四十字标题'.repeat(8),images:[{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',width:1280,height:720}]}
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
    const reply=(json,status=200)=>route.fulfill({json,status,headers})
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers})
    if(path==='/api/posts'&&request.method()==='POST'){
      submitted.push(request.postDataJSON())
      return submitted.length===1?reply({error:'unavailable'},503):reply(post,201)
    }
    if(path==='/api/places')return reply({items:[{id:placeId,name:'图书馆',enabled:true,category:'校园地标'}]})
    if(path==='/api/users/me'||path==='/api/me')return reply(user)
    if(path==='/api/posts')return reply({items:[post,old],nextCursor:null})
    if(path==='/api/posts/'+postId)return reply(post)
    if(path==='/api/posts/'+oldId)return reply(old)
    if(path==='/api/posts/'+photoId)return reply(photoPost)
    if(path.startsWith('/api/media/'))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzFoAAAAASUVORK5CYII=','base64'),headers})
    if(path.endsWith('/browse'))return reply({ids:[postId,oldId]})
    if(path.endsWith('/comments'))return reply({items:[],total:0})
    return reply({items:[],total:0,ids:[],counts:{}})
  })
  await page.goto(origin+'/#/publish')
  const titleInput=page.getByLabel('帖子标题',{exact:false})
  await titleInput.waitFor()
  await titleInput.fill(title)
  await page.getByRole('button',{name:'关闭',exact:true}).click()
  await page.getByRole('button',{name:'保存草稿并退出',exact:true}).click()
  await page.waitForURL('**/#/map')
  await page.goto(origin+'/#/publish')
  await page.getByRole('button',{name:new RegExp(title)}).click()
  assert.equal(await titleInput.inputValue(),title,'Title-only edits must survive saving and restoring drafts')
  await page.getByLabel('选择校园地点',{exact:true}).selectOption(placeId)
  await page.getByLabel('回忆正文',{exact:true}).fill(body)
  await titleInput.fill('长'.repeat(41))
  assert.equal(await page.getByRole('button',{name:'发布',exact:true}).isEnabled(),false)
  await titleInput.fill('😀'.repeat(40))
  assert.equal(await page.getByRole('button',{name:'发布',exact:true}).isEnabled(),true,'Count Unicode characters, not UTF-16 units')
  await titleInput.fill(title)
  mkdirSync('output/post-title',{recursive:true})
  await page.screenshot({path:'output/post-title/publish.png'})
  await page.getByRole('button',{name:'发布',exact:true}).click()
  await page.locator('[data-publish-err]').waitFor()
  assert.equal(await titleInput.isDisabled(),true,'Uncertain submissions retain their frozen title')
  await page.getByRole('button',{name:'发布',exact:true}).click()
  await page.waitForURL(/#\/map\?/)
  assert.equal(submitted[0].title,title)
  assert.equal(submitted[0].body,body)
  assert.deepEqual(submitted[1],submitted[0],'Retries must send the same title, body and idempotency key')
  await page.goto(origin+'/#/campus')
  const cover=page.locator(`[data-feed-id="${postId}"] .post-text-cover p`)
  await cover.waitFor()
  assert.equal(await cover.textContent(),title,'Campus cover must show the explicit title')
  assert.equal(await page.locator(`[data-feed-id="${oldId}"] .post-text-cover p`).textContent(),old.body)
  await page.goto(origin+'/#/feed?id='+postId)
  await page.getByRole('heading',{name:title,exact:true}).waitFor()
  assert.equal(await page.locator('.reader__paper > p').textContent(),body,'Title must not replace the body')
  await page.screenshot({path:'output/post-title/detail.png'})
  await page.getByRole('button',{name:'展开全文',exact:true}).click()
  assert.equal(await page.locator('.reader__fullBody h2').textContent(),title)
  assert.equal(await page.locator('.reader__fullBody p').textContent(),body)
  await page.goto(origin+'/#/feed?id='+photoId)
  await page.getByRole('heading',{name:photoPost.title,exact:true}).waitFor()
  const titleBox=page.locator('.reader__caption .reader__title')
  assert(await titleBox.evaluate(el=>el.scrollHeight<=el.clientHeight),'Full title must not be visually clipped')
  assert.equal(await page.locator('.reader__bodyOpen p').evaluate(el=>getComputedStyle(el,'::first-line').fontSize),'17px','Body first line must not be styled as a second title')
  await page.goto(origin+'/#/feed?id='+oldId)
  await page.locator('.reader__paper > p').waitFor()
  assert.equal(await page.locator('.reader__title').count(),0,'Legacy posts do not acquire a fabricated title')
  await page.goto(origin+'/#/me')
  await page.locator('.memory-card__title').first().waitFor()
  assert((await page.locator('.memory-card__title').allTextContents()).includes(title))
  console.log('PASS post title UI: optional title, 40-character limit, draft restoration, frozen retries, separate body, campus cover, detail and personal posts, legacy fallback')
}finally{await browser?.close();dev.kill()}
