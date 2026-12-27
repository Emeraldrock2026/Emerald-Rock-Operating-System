import { describe,expect,it } from "vitest";
import { canAttachIntegrity,canUseRiver } from "./access";
import { parseRiverControls,parseRiverGate,RIVER_CLOSED,riverCallReady } from "./controls";
import type {MembershipContext} from "../permissions";
const m=(role:MembershipContext["role"],status:MembershipContext["status"]="active"):MembershipContext=>({role,status,tenantActive:true,commercialAccess:true,enabledModules:new Set(["clients_projects","programmes"])});
const owner=parseRiverGate({ready:true,owner:true,ownerEstablished:true,allowed:true,emergencyOff:false,scopes:["projects","integrity"]});
describe("River defaults to a verified owner, with explicit scoped grants only",()=>{
 it("denies every role without database capability, including admins and directors",()=>{for(const role of ["owner_admin","resource_manager","employee"] as const){expect(canUseRiver(m(role))).toBe(false);expect(canUseRiver(m(role),RIVER_CLOSED)).toBe(false);}});
 it("lets the verified owner use it and all other active roles only with an explicit grant",()=>{expect(canUseRiver(m("owner_admin"),owner)).toBe(true);const grant={...owner,owner:false};for(const role of ["owner_admin","resource_manager","employee"] as const)expect(canUseRiver(m(role),grant)).toBe(true);});
 it("does not accept an owner flag if ownership is not established",()=>{const x=parseRiverGate({...owner,ownerEstablished:false});expect(x.owner).toBe(false);expect(x.allowed).toBe(false);expect(x.scopes).toEqual([]);});
 it("fails closed on absent, malformed or empty capabilities",()=>{for(const x of [null,[],{},"owner",{...owner,ready:false},{...owner,scopes:[]},{...owner,scopes:["payroll"]}])expect(parseRiverGate(x).allowed).toBe(false);});
 it("emergency off and revocation immediately deny River but don't revoke Control Centre ownership",()=>{const off=parseRiverGate({...owner,emergencyOff:true});expect(off.owner).toBe(true);expect(canUseRiver(m("owner_admin"),off)).toBe(false);expect(canUseRiver(m("employee"),{...owner,owner:false,allowed:false})).toBe(false);});
 it("refuses suspended, invited, removed, inactive-business and anonymous access regardless of grant",()=>{for(const status of ["suspended","invited","removed"] as const)expect(canUseRiver(m("owner_admin",status),owner)).toBe(false);expect(canUseRiver({...m("owner_admin"),tenantActive:false},owner)).toBe(false);expect(canUseRiver(null,owner)).toBe(false);});
 it("only shares integrity with that scope and with the Programmes module on",()=>{expect(canAttachIntegrity(m("employee"),owner)).toBe(true);expect(canAttachIntegrity(m("owner_admin"),{...owner,scopes:["projects"]})).toBe(false);expect(canAttachIntegrity({...m("owner_admin"),enabledModules:new Set(["clients_projects"])},owner)).toBe(false);});
 it("never treats requested money or token/request bounds as a genuine enforced credit ceiling",()=>{const c={requestLimit:10,inputCharLimit:10000,outputTokenLimit:500,requestedCreditBudget:1,creditCeilingVerified:false,usageVerified:false};expect(riverCallReady(c)).toBe(false);expect(riverCallReady({...c,creditCeilingVerified:true})).toBe(false);expect(riverCallReady({...c,creditCeilingVerified:true,usageVerified:true})).toBe(true);expect(riverCallReady({...c,creditCeilingVerified:true,usageVerified:true,requestedCreditBudget:null})).toBe(false);expect(riverCallReady(null)).toBe(false);});
  it("reads spending controls strictly: anything missing or malformed is not ready", () => {
    expect(parseRiverControls(null)).toBeNull(); expect(parseRiverControls([])).toBeNull();
    expect(riverCallReady(parseRiverControls({}))).toBe(false);
    expect(riverCallReady(parseRiverControls({ requestLimit: 10, inputCharLimit: 20000, outputTokenLimit: 500, requestedCreditBudget: 3, creditCeilingVerified: "true", usageVerified: true }))).toBe(false);
    expect(riverCallReady(parseRiverControls({ requestLimit: 10, inputCharLimit: 20000, outputTokenLimit: 500, requestedCreditBudget: null, creditCeilingVerified: true, usageVerified: true }))).toBe(false);
    expect(riverCallReady(parseRiverControls({ requestLimit: 10, inputCharLimit: 20000, outputTokenLimit: 500, requestedCreditBudget: 3, creditCeilingVerified: true, usageVerified: true }))).toBe(true); // made-up test values
  });
});
