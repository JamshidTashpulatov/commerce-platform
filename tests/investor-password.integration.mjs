import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import pg from "pg";

// Runs against the disposable database used by staff-api.integration.mjs. It can also run alone.
const origin="http://127.0.0.1:3100";
const storeId="00000000-0000-4000-8000-000000000001";

test("an administrator issues an investor password; the investor signs in at /investor with phone and password",async()=>{
  assert.equal(process.env.COMMERCE_TEST_MODE,"1");
  const url=new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/commerce_test");
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
  try{
    await pool.query("INSERT INTO stores(id,name) VALUES($1,'Isolated test store') ON CONFLICT DO NOTHING",[storeId]);
    await pool.query("DELETE FROM investor_login_limits WHERE store_id=$1",[storeId]);
    async function session(role){
      const account=randomUUID();const token=randomBytes(32).toString("base64url");
      await pool.query("INSERT INTO accounts(id) VALUES($1)",[account]);
      await pool.query("INSERT INTO memberships(store_id,account_id,role) VALUES($1,$2,$3)",[storeId,account,role]);
      await pool.query("INSERT INTO sessions(token_hash,account_id,password_store_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [createHash("sha256").update(token).digest("hex"),account,role==="admin"?storeId:null]);
      return {id:account,cookie:"__Host-store_session="+token};
    }
    async function call(path,method="GET",body,cookie){
      const res=await fetch(origin+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{"Content-Type":"application/json",Origin:origin})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      return {status:res.status,data:await res.json(),cookie:res.headers.get("set-cookie")?.split(";")[0]};
    }
    const admin=await session("admin");const seller=await session("seller");
    const accounts="/api/admin/investors/accounts";
    const digits=String(Math.floor(Math.random()*1e9)).padStart(9,"0");const phone="+998"+digits;
    const created=await call(accounts,"POST",{name:"Parolli investor",phone},admin.cookie);
    assert.equal(created.status,201);const investorId=created.data.id;
    const noPhone=await call(accounts,"POST",{name:"Eski investor",telegramId:String(800000000+Math.floor(Math.random()*1e8))},admin.cookie);
    assert.equal(noPhone.status,201);

    // Only owner/admin issue a password; the investor needs a sign-in phone first.
    assert.equal((await call(accounts,"POST",{action:"setPassword",accountId:investorId},seller.cookie)).status,403);
    assert.equal((await call(accounts,"POST",{action:"setPassword",accountId:noPhone.data.id},admin.cookie)).status,409);
    const issued=await call(accounts,"POST",{action:"setPassword",accountId:investorId},admin.cookie);
    assert.equal(issued.status,201);
    const password=issued.data.password;
    // The administrator sees the phone and password again later; nobody else does.
    const shown=await call(accounts,"POST",{action:"credentials",accountId:investorId},admin.cookie);
    assert.equal(shown.status,200);assert.equal(shown.data.phone,phone);assert.equal(shown.data.password,password);
    assert.equal((await call(accounts,"POST",{action:"credentials",accountId:investorId},seller.cookie)).status,403);
    const sealed=(await pool.query("SELECT password_cipher FROM investor_credentials WHERE account_id=$1",[investorId])).rows[0].password_cipher;
    assert.ok(sealed&&!sealed.includes(password),"the password is stored sealed, not in clear");
    assert.match(password,/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    const stored=(await pool.query("SELECT password_hash FROM investor_credentials WHERE account_id=$1",[investorId])).rows[0];
    assert.equal(stored.password_hash.toString("utf8").includes(password),false);

    const login=(p,pw)=>call("/api/auth/investor","POST",{phone:p,password:pw});
    assert.equal((await login(phone,"wrong-pass-word")).status,401);
    assert.equal((await login("+998"+String((Number(digits)+1)%1e9).padStart(9,"0"),password)).status,401);
    assert.equal((await login("123",password)).status,400);
    // Case, spaces and dashes do not matter; the session opens the investor's own data.
    const ok=await login("+998 "+digits.slice(0,2)+" "+digits.slice(2),password.toUpperCase().replaceAll("-"," "));
    assert.equal(ok.status,200,JSON.stringify(ok.data));
    assert.ok(ok.cookie?.startsWith("__Host-store_session="));
    assert.equal((await call("/api/investor/summary","GET",undefined,ok.cookie)).status,200);
    // The investor session is not a staff session.
    assert.equal((await call("/api/admin/orders","GET",undefined,ok.cookie)).status,403);

    // A new password: no old one needed, the old one stops working, password sessions end.
    const again=await call(accounts,"POST",{action:"setPassword",accountId:investorId},admin.cookie);
    assert.equal(again.status,201);assert.notEqual(again.data.password,password);
    assert.equal((await call("/api/investor/summary","GET",undefined,ok.cookie)).status,403);
    assert.equal((await login(phone,password)).status,401);
    assert.equal((await login(phone,again.data.password)).status,200);

    // Ten wrong passwords lock that investor's sign-in for a while, even with the right one.
    for(let i=0;i<10;i++)assert.equal((await login(phone,"nope-nope-nope")).status,401);
    assert.equal((await login(phone,again.data.password)).status,429);
    // Issuing a new password clears the lock.
    const third=await call(accounts,"POST",{action:"setPassword",accountId:investorId},admin.cookie);
    assert.equal((await login(phone,third.data.password)).status,200);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE entity_id=$1 AND action='investor_password_set'",[investorId])).rows[0].n,3);
    // The administrator changes the phone; the password stays and the old phone stops working.
    const newPhone="+998"+String((Number(digits)+1)%1e9).padStart(9,"0");
    assert.equal((await call(accounts,"POST",{action:"setSignInPhone",accountId:investorId,phone:newPhone},admin.cookie)).status,200);
    assert.equal((await login(phone,third.data.password)).status,401);
    const signedIn=await login(newPhone,third.data.password);
    assert.equal(signedIn.status,200);
    assert.equal((await call(accounts,"POST",{action:"credentials",accountId:investorId},admin.cookie)).data.phone,newPhone);
    // The investor sees their own name and phone.
    const cookie=signedIn.cookie;
    const summary=await call("/api/investor/summary","GET",undefined,cookie);
    assert.deepEqual(summary.data.profile,{name:"Parolli investor",phone:newPhone});
    // A contract is shown only for an order this investor funds.
    assert.equal((await call("/api/investor/orders/"+randomUUID()+"/contract","GET",undefined,cookie)).status,404);
    assert.equal((await call("/api/investor/orders/"+randomUUID()+"/contract","GET",undefined,admin.cookie)).status,403);
  }finally{await pool.end();}
});
