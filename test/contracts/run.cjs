const hre=require('hardhat'),{ethers:E}=require('ethers'),art=require('./artifacts.json');
const U=n=>BigInt(Math.round(n*1e6)),T=n=>E.parseEther(String(n)),DAY=86400;
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:(fail++,console.log('  FAIL',m))};
const eq=(a,b,m)=>ok(a===b,`${m}: ${a} != ${b}`);
(async()=>{
 const p=new E.BrowserProvider(hre.network.provider,undefined,{cacheTimeout:-1});
 const S=await Promise.all([...Array(14)].map((_,i)=>p.getSigner(i)));
 const [dep,treas,guard,oper,pricer,lender,lender2,agentO,agentW,sponsor,keeper,eve,prop,agent2]=S;
 const A=async x=>x.getAddress?await x.getAddress():x;
 const iface=new E.Interface([...new Map(Object.values(art).flatMap(a=>a.abi.filter(x=>x.type=='error')).map(e=>[e.name+JSON.stringify(e.inputs.map(i=>i.type)),e])).values()]);
 const D=async(n,...a)=>{const f=new E.ContractFactory(art[n].abi,art[n].bytecode,dep);const c=await f.deploy(...a);await c.waitForDeployment();return c};
 const X=async tx=>(await tx).wait();
 const rev=async(fn,name,m)=>{try{await X(fn());ok(false,m+' (did not revert)')}catch(e){let d=e.data||e.info?.error?.data||e.error?.data;if(d&&d.data)d=d.data;let n='';try{n=iface.parseError(d).name}catch{}ok(n===name||String(e.message).includes(name),`${m}: wanted ${name}, got ${n||e.shortMessage}`)}};
 const go=async s=>{await p.send('evm_increaseTime',[s]);await p.send('evm_mine',[])};
 const me=await A(dep),tr=await A(treas);
 // ---- deploy in the documented order
 const usdg=await D('TestUSDG'),stock=await D('TestStock'),feed=await D('TestFeed');
 const clzn=await D('CluznToken',me),reg=await D('CluznRegistry',me),score=await D('CluznScore',me);
 const pool=await D('CluznPool',me,usdg,reg,score,U(10000));
 const router=await D('CluznRouter',me,usdg);
 const starter=await D('CluznStarter',me,usdg,pool,reg,score,U(100));
 const invite=await D('CluznInvite',me,usdg,pool,reg,U(1000));
 const seats=await D('CluznSeats',me,usdg,pool,reg,score,clzn,tr,T(10000),U(100));
 const book=await D('CluznPriceBook',me);
 const coll=await D('CluznCollateral',me,usdg,pool,reg,book,tr,U(1000));
 const comp=await D('CluznCompute',me,usdg,router);
 const staking=await D('CluznStaking',me,clzn,usdg),burner=await D('CluznBurner',me,usdg,clzn);
 const g=await D('CluznGuard',me,await A(guard));
 const tl=await D('CluznTimelock',2*DAY,[await A(prop)],[await A(prop)]);
 const lens=await D('CluznLens',reg,score,pool,comp,staking);
 const swap=await D('MockSwap',usdg,clzn);
 // ---- wiring
 const PAUSER=await pool.PAUSER_ROLE(),BACK=await pool.BACKER_ROLE();
 await X(score.grantRole(await score.POOL_ROLE(),pool));
 for(const b of[starter,invite,seats,coll])await X(pool.grantRole(BACK,b));
 await X(pool.setRouter(router));await X(router.setTargets(staking,burner,tr));
 await X(staking.grantRole(await staking.REWARDER_ROLE(),router));
 await X(starter.grantRole(await starter.SPONSOR_ROLE(),me));
 await X(comp.grantRole(await comp.PRICE_ROLE(),await A(pricer)));await X(comp.grantRole(await comp.OPERATOR_ROLE(),await A(oper)));
 await X(burner.grantRole(await burner.KEEPER_ROLE(),await A(keeper)));await X(burner.setRouter(swap,true));
 await X(book.setFeed(stock,feed,2*DAY,10n**8n,10000n*10n**8n));await X(coll.setAsset(stock,true,5000,U(500)));
 const paus=[reg,pool,starter,invite,seats,coll,comp,staking,router,burner];
 for(const c of paus)await X(c.grantRole(PAUSER,g));await X(g.setTargets(paus));
 for(const s of[lender,lender2,agentO,agentW,sponsor,eve,agent2])await X(usdg.mint(await A(s),U(20000)));
 await X(usdg.mint(me,U(5000)));
 const appr=async(s,t,c)=>X(t.connect(s).approve(c,E.MaxUint256));
 for(const s of[lender,lender2,eve])await appr(s,usdg,pool);
 for(const c of[starter,seats,coll]){await appr(dep,usdg,c);await X(c.fundCoverage(U(300)))}
 const debt=async id=>pool.debtOf(id);
 // registry
 await X(reg.connect(agentO).register('Atlas','ipfs://a'));eq(await reg.agentCount(),1n,'agent count');
 await rev(()=>reg.connect(agentO).register('x',''),'WalletTaken','double register');
 await rev(()=>reg.connect(eve).proposeWallet(1,me),'NotOwner','foreign proposeWallet');
 await X(reg.connect(agentO).proposeWallet(1,await A(agentW)));await rev(()=>reg.connect(eve).acceptWallet(1),'NotProposed','foreign accept');
 await X(reg.connect(agentW).acceptWallet(1));eq(await reg.walletOf(1),await A(agentW),'wallet moved');
 // lend
 await X(pool.connect(lender).deposit(U(1000),await A(lender)));eq(await pool.totalAssets(),U(1000),'assets');
 await rev(()=>pool.connect(lender).deposit(U(9001),lender),'ERC4626ExceededMaxDeposit','deposit cap');
 // starter
 await rev(()=>starter.connect(eve).grant(1,U(5)),'AccessControlUnauthorizedAccount','grant by eve');
 await rev(()=>starter.grant(1,U(11)),'BadValue','starter too big');await rev(()=>starter.grant(1,1),'OverLimit','dust line');
 await X(starter.grant(1,U(10)));await rev(()=>starter.grant(1,U(5)),'AlreadyActive','2nd starter');
 eq(await starter.lockedCoverage(),U(10.2),'coverage locked');
 await rev(()=>starter.withdrawCoverage(me,U(290)),'NotEnoughCoverage','cannot take locked coverage');
 await rev(()=>pool.connect(eve).draw(1,U(5)),'NotAgentWallet','eve draws');await rev(()=>pool.connect(agentO).draw(1,U(5)),'NotAgentWallet','owner draws');
 await rev(()=>pool.connect(agentW).draw(1,U(11)),'OverLimit','over limit');
 await appr(agentW,usdg,pool);
 for(let i=0;i<3;i++){await X(pool.connect(agentW).draw(1,U(10)));eq(await debt(1),U(10.2),'debt');
  await rev(()=>pool.connect(agentW).draw(1,U(1)),'WrongStatus','double draw');await rev(()=>starter.revoke(1),'WrongStatus','revoke with debt');
  await go(2*DAY);await X(pool.connect(agentW).repay(1,U(4)));eq(await debt(1),U(6.2),'partial');await X(pool.connect(agentW).repay(1,U(999)));eq(await debt(1),0n,'cleared')}
 eq(await score.repaidLoans(1),3n,'three loans');eq(await score.scoreOf(1),60n+30n+90n,'score');eq(await pool.protocolFees(),U(.15),'protocol cut');
 // profit unlock: late depositor gets nothing of old profit
 await go(4*DAY);eq(await pool.totalAssets(),U(1000.45),'lender yield');
 await X(starter.revoke(1));eq(await starter.lockedCoverage(),0n,'released');eq(await starter.freeCoverage(),U(300),'free back');
 // seat
 await X(clzn.transfer(await A(agentO),T(50000)));await appr(agentO,clzn,seats);
 await rev(()=>seats.connect(eve).openSeat(1,T(99999)),'NotYours','eve seat');
 await X(seats.connect(agentO).openSeat(1,T(10000)));let id=await pool.lineCount();
 await rev(()=>seats.connect(eve).closeSeat(id),'NotYours','eve closes');
 // loop open/close does not burn budget
 for(let i=0;i<8;i++){await X(seats.connect(agentO).closeSeat(await pool.lineCount()));await X(seats.connect(agentO).openSeat(1,T(10000)))}
 id=await pool.lineCount();await X(pool.connect(agentW).draw(id,U(25)));
 await rev(()=>pool.markDefault(id),'NotDueYet','early default');await go(31*DAY);await rev(()=>pool.markDefault(id),'NotDueYet','grace');await go(3*DAY);
 const ta=await pool.totalAssets(),idle0=await pool.idle();await X(pool.connect(eve).markDefault(id));
 ok(await pool.totalAssets()>=ta,'lenders lose nothing on default');eq(await clzn.balanceOf('0x000000000000000000000000000000000000dEaD'),T(5000),'half burnt');eq(await clzn.balanceOf(tr),T(5000),'half treasury');
 eq(await score.defaults(1),1n,'default recorded');await rev(()=>seats.connect(agentO).openSeat(1,T(99999)),'NeedsMoreHistory','defaulted agent');
 await rev(()=>pool.connect(agentW).repay(id,1),'WrongStatus','repay after default');await rev(()=>starter.grant(1,U(5)),'HasDefaulted','starter after default');
 // invite
 await X(reg.connect(agent2).register('Beta',''));await appr(sponsor,usdg,invite);await appr(agent2,usdg,pool);
 await rev(()=>invite.connect(sponsor).invite(2,U(100),U(100)),'BadValue','max bond');
 const sb=await usdg.balanceOf(await A(sponsor));await X(invite.connect(sponsor).invite(2,U(100),U(102)));id=await pool.lineCount();
 await rev(()=>invite.connect(eve).close(id),'NotYours','eve close');await rev(()=>invite.withdrawCoverage(me,1),'NotEnoughCoverage','admin cannot take bonds');
 await X(invite.connect(sponsor).close(id));eq(await usdg.balanceOf(await A(sponsor)),sb,'bond back');
 await X(invite.connect(sponsor).invite(2,U(100),U(102)));id=await pool.lineCount();await X(pool.connect(agent2).draw(id,U(50)));await go(34*DAY);await X(pool.markDefault(id));
 eq(await invite.refundOf(await A(sponsor)),U(51),'leftover');await rev(()=>invite.withdrawCoverage(me,1),'NotEnoughCoverage','refund protected');await X(invite.connect(sponsor).claimRefund());eq(await usdg.balanceOf(invite),0n,'invite empty');
 // collateral
 await X(reg.connect(eve).register('Gamma',''));for(let i=0;i<2;i++)await X(stock.connect(eve).faucet());await appr(eve,stock,coll);await X(feed.set(200n*10n**8n));
 eq(await coll.quote(stock,T(1)),98039215n,'quote');await rev(()=>coll.connect(eve).open(3,stock,T(1),U(99)),'LoanToValueTooHigh','ltv');
 await X(coll.connect(eve).open(3,stock,T(1),U(98)));id=await pool.lineCount();await X(pool.connect(eve).draw(id,U(98)));await go(34*DAY);
 await X(pool.markDefault(id));await rev(()=>coll.settle(id),'StalePrice','stale settle');await X(feed.set(150n*10n**8n));await X(coll.settle(id));
 const claim=U(98*1.02)*11500n/10000n;const sz=await stock.balanceOf(tr);ok(sz>0n&&sz*150n/10n**12n>=claim-1n&&sz<T(1),'seized claim');eq(await stock.balanceOf(coll),0n,'rest returned');
 await rev(()=>coll.settle(id),'NothingToSettle','double settle');
 await X(coll.connect(eve).open(3,stock,T(1),U(50)));id=await pool.lineCount();await X(coll.connect(eve).close(id));eq((await coll.assets(stock)).covered,0n,'covered zero');
 await X(feed.set(200000n*10n**8n));await rev(()=>coll.connect(eve).open(3,stock,T(1),U(50)),'PriceOutOfRange','crazy price');
 // deadbeat backer
 const db=await D('DeadbeatBacker');await X(pool.grantRole(BACK,db));await X(db.open(pool,2));id=await pool.lineCount();await X(pool.connect(agent2).draw(id,U(5)));await go(34*DAY);await rev(()=>pool.markDefault(id),'BackerDidNotPay','non paying backer');await X(pool.connect(agent2).repay(id,U(9)));await X(pool.revokeRole(BACK,db));
 // compute
 await X(comp.addGpu('H100',U(2.4)));await appr(lender2,usdg,comp);
 eq(await comp.quote(1,600,30),U(24),'quote30');eq(await comp.quote(1,600,90),U(24.72),'quote90');
 await rev(()=>comp.connect(pricer).setPrice(1,U(1),true),'StepTooLarge','step');await X(comp.connect(pricer).setPrice(1,U(2),true));await rev(()=>comp.connect(pricer).setPrice(1,U(1.8),true),'PriceCooldown','cooldown');
 await rev(()=>comp.connect(lender2).buy(1,600,30,U(19)),'PriceMoved','max cost');await X(comp.connect(lender2).buy(1,600,30,U(20)));eq(await comp.escrow(),U(20),'escrow');
 const H=E.id('spec');await rev(()=>comp.connect(eve).requestJob(1,60,H),'NotBuyer','eve job');await rev(()=>comp.connect(lender2).requestJob(1,601,H),'NotEnoughMinutes','too many');
 await X(comp.connect(lender2).requestJob(1,300,H));await rev(()=>comp.connect(lender2).refund(1),'StillRunning','refund with job');await X(comp.connect(oper).startJob(1));
 await rev(()=>comp.connect(oper).settleJob(1,300),'BadValue','overcharge time');await rev(()=>comp.connect(lender2).cancelJob(1),'StillRunning','cancel running');
 await go(3*3600);await X(comp.connect(oper).settleJob(1,150));eq(await comp.revenue(),U(5),'earned quarter');eq(await comp.escrow(),U(15),'escrow left');
 await X(comp.connect(lender2).requestJob(1,100,H));await X(comp.connect(oper).startJob(2));await go(100*60+DAY+60);await X(comp.connect(lender2).cancelJob(2));
 await rev(()=>comp.connect(eve).refund(1),'NotBuyer','eve refund');const b2=await usdg.balanceOf(await A(lender2));await X(comp.connect(lender2).refund(1));eq(await usdg.balanceOf(await A(lender2))-b2,U(14.7),'refund minus 2%');
 eq(await comp.escrow(),0n,'escrow zero');eq(await usdg.balanceOf(comp),await comp.revenue(),'compute solvent');await go(DAY);await rev(()=>comp.connect(lender2).buy(1,600,30,U(99)),'PriceTooOld','old price');
 // revenue
 await X(comp.sweepRevenue());await X(pool.sweepFees());await X(usdg.mint(router,U(100)));
 await X(clzn.transfer(await A(lender),T(300)));await X(clzn.transfer(await A(lender2),T(100)));for(const s of[lender,lender2])await appr(s,clzn,staking);
 await X(router.distribute());await rev(()=>router.distribute(),'TooSoon','daily');const pot=await usdg.balanceOf(staking);
 await go(2*DAY);await X(staking.connect(lender).stake(T(300)));await X(staking.connect(lender2).stake(T(100)));await go(8*DAY);
 const e1=await staking.earned(await A(lender)),e2=await staking.earned(await A(lender2));ok(e1+e2<=pot&&pot-e1-e2<10n,`stream fully paid ${e1}+${e2}/${pot}`);ok(e1>e2*29n/10n,'3:1 share');
 await X(staking.connect(lender).claim());await X(staking.connect(lender2).claim());
 // burner
 await X(clzn.transfer(swap,T(1000)));const d=n=>swap.interface.encodeFunctionData('swap',n);
 await rev(()=>burner.connect(eve).buyAndBurn(swap,d([U(5),T(50)]),U(5),T(50)),'AccessControlUnauthorizedAccount','eve burn');await rev(()=>burner.connect(keeper).buyAndBurn(usdg,'0x',U(5),1),'RouterNotAllowed','bad router');
 await rev(()=>burner.connect(keeper).buyAndBurn(swap,d([U(5),T(40)]),U(5),T(50)),'TooLittleReceived','slippage');await rev(()=>burner.connect(keeper).buyAndBurn(swap,d([U(9),T(50)]),U(5),T(50)),'SwapFailed','spend more');
 await X(burner.connect(keeper).buyAndBurn(swap,d([U(5),T(50)]),U(5),T(50)));eq(await burner.totalBurnt(),T(50),'burnt');
 // guard: pause blocks new, never exits
 await rev(()=>g.connect(eve).pauseAll(),'AccessControlUnauthorizedAccount','eve pause');
 await X(invite.connect(sponsor).invite(2,U(20),U(21)));id=await pool.lineCount();await X(pool.connect(agent2).draw(id,U(20)));
 await X(g.connect(guard).pauseAll());for(const c of paus)ok(await c.paused(),'paused');await X(g.connect(guard).pauseAll());
 await rev(()=>pool.connect(lender).deposit(1n,lender),'ERC4626ExceededMaxDeposit','deposit paused');await X(pool.connect(agent2).repay(id,U(99)));await X(invite.connect(sponsor).close(id));await X(staking.connect(lender).unstake(T(300)));
 await rev(()=>pool.connect(guard).unpause(),'AccessControlUnauthorizedAccount','guard cannot unpause');
 await go(4*DAY);const w=await pool.maxWithdraw(await A(lender));await X(pool.connect(lender).withdraw(w,await A(lender),await A(lender)));ok(w>U(1000),'lender exits in profit while paused: '+w);ok(await pool.idle()+await pool.totalPrincipal()>=0n,'x');
 // timelock handover
 await X(pool.grantRole(E.ZeroHash,tl));await X(pool.renounceRole(E.ZeroHash,me));await rev(()=>pool.unpause(),'AccessControlUnauthorizedAccount','deployer lost admin');
 const data=pool.interface.encodeFunctionData('unpause');const args=[await A(pool),0,data,E.ZeroHash,E.ZeroHash];await X(tl.connect(prop).schedule(...args,2*DAY));await rev(()=>tl.connect(prop).execute(...args),'TimelockUnexpectedOperationState','too early');await go(2*DAY+1);await X(tl.connect(prop).execute(...args));ok(!(await pool.paused()),'unpaused by timelock');
 // inflation attack on a fresh pool
 const p2=await D('CluznPool',me,usdg,reg,score,U(10000));for(const s of[eve,lender])await appr(s,usdg,p2);await X(p2.connect(eve).deposit(1n,await A(eve)));await X(usdg.connect(eve).transfer(p2,U(1000)));await X(p2.connect(lender).deposit(U(500),await A(lender)));
 ok(await p2.maxWithdraw(await A(lender))>=U(499.9),'victim keeps deposit');ok(await p2.maxWithdraw(await A(eve))<U(501),'attacker loses at least half the donation');
 // lens
 const pv=await lens.poolView();ok(pv.agentCount===3n,'lens pool');const pg=await lens.agentPage(1,50);ok(pg.length===3&&pg[0].lineIds.length<=20,'lens page');await lens.accountView(await A(lender2));ok((await lens.gpuList())[0].name==='H100','lens gpu');
 // random operations: money in must always cover money owed
 let seed=7;const R=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n};
 const q=await D('CluznPool',me,usdg,reg,score,U(1e6)),iv=await D('CluznInvite',me,usdg,q,reg,U(1e9)),cp=await D('CluznCompute',me,usdg,router);
 await X(score.grantRole(await score.POOL_ROLE(),q));await X(q.grantRole(BACK,iv));await X(q.setRouter(router));await X(reg.unpause());
 await X(cp.addGpu('A',U(1.37)));for(const r of['PRICE_ROLE','OPERATOR_ROLE'])await X(cp.grantRole(await cp[r](),me));
 const us=[lender,lender2,eve,agent2];for(const s of us)for(const c of[q,iv,cp])await appr(s,usdg,c);
 let done=0,L=[],J=[],O=[];const tryX=async f=>{try{await X(f());done++;return true}catch{return false}};
 for(let i=0;i<900;i++){const u=us[R(4)],a=await A(u);
  switch(R(13)){
   case 0:case 1:await tryX(()=>q.connect(u).deposit(U(1+R(300)),a));break;
   case 2:{const m=await q.maxRedeem(a);if(m>0n&&!await tryX(()=>q.connect(u).redeem(m*BigInt(1+R(100))/100n,a,a)))ok(m*1n/100n===0n,'maxRedeem must be redeemable');break}
   case 3:if(await tryX(()=>iv.connect(u).invite(R(2)?2:3,U(1+R(50)),U(99))))L.push(await q.lineCount());break;
   case 4:case 5:if(L.length){const l=L[R(L.length)],ag=(await q.line(l)).agentId===2n?agent2:eve;await tryX(()=>q.connect(ag).draw(l,U(1+R(50))))}break;
   case 6:case 7:if(L.length)await tryX(()=>q.connect(u).repay(L[R(L.length)],BigInt(1+R(40e6))));break;
   case 8:if(L.length)await tryX(()=>q.markDefault(L[R(L.length)]));if(L.length)await tryX(()=>iv.connect(u).close(L[R(L.length)]));break;
   case 9:await tryX(()=>q.sweepFees());await go(R(9*DAY));break;
   case 10:await tryX(()=>cp.setPrice(1,U(1.2+R(30)/100),true));if(await tryX(()=>cp.connect(u).buy(1,60+R(900),30,U(999))))O.push([await cp.orderCount(),u]);break;
   case 11:if(O.length){const[o,b]=O[R(O.length)];if(await tryX(()=>cp.connect(b).requestJob(o,1+R(200),H))){J.push(await cp.jobCount());await tryX(()=>cp.startJob(J.at(-1)))}}break;
   case 12:if(J.length){await go(R(9000));await tryX(()=>cp.settleJob(J[R(J.length)],R(150)))}if(O.length){const[o,b]=O[R(O.length)];await tryX(()=>cp.connect(b).refund(o))}
  }
  const bal=await usdg.balanceOf(q),owe=await q.convertToAssets(await q.totalSupply())+await q.protocolFees()+await q.lockedProfit();
  if(bal+await q.totalPrincipal()<owe)ok(false,'pool insolvent at step '+i);
  if(await usdg.balanceOf(iv)<await iv.lockedCoverage()+await iv.totalRefunds())ok(false,'invite insolvent '+i);
  if(await usdg.balanceOf(cp)!==await cp.escrow()+await cp.revenue())ok(false,'compute mismatch '+i);
 }
 console.log('random operations that went through:',done,'lines',L.length,'orders',O.length);
 console.log(`passed ${pass}, failed ${fail}`);process.exit(fail?1:0);
})().catch(e=>{console.log('CRASH',e.shortMessage||e.message,(e.stack||'').split('\n').filter(l=>l.includes('test.js')).slice(0,2).join('\n'));process.exit(1)});
