import { describe, expect, it } from "vitest";
import { chargePreview, movable, requestDays, shiftRequest, type NativeRequest } from "./leave-native";
const r: NativeRequest = { id:"a",version:1,leave_type:"annual",starts_on:"2027-03-25",ends_on:"2027-03-30",first_part:"pm",last_part:"am",days:1,day_hours:[],on_behalf:false,status:"approved",note:"",decision_note:"" };
const patterns = [{effectiveFrom:"2026-01-01",hours:[8,8,8,8,8,0,0] as const}];
describe("native leave days", () => {
  it("counts full and half days, not hours relabelled", () => { expect(chargePreview("2027-03-25","2027-03-30","pm","am",patterns,new Map([["2027-03-26","BH"],["2027-03-29","BH"]]))).toEqual({days:1,problem:null}); });
  it("full day is one even with a shorter working pattern", () => { expect(chargePreview("2027-02-01","2027-02-01","full","full",[{effectiveFrom:"2026-01-01",hours:[4,8,8,8,8,0,0]}],new Map()).days).toBe(1); });
  it("no pattern refuses a preview", () => { expect(chargePreview("2027-02-01","2027-02-01","full","full",[],new Map()).problem).toBeTruthy(); });
  it("bad boundary is refused", () => { expect(chargePreview("2027-02-01","2027-02-03","am","full",patterns,new Map()).problem).toBeTruthy(); });
  it("only own eligible future requests can be moved", () => { expect(movable(r,"2027-01-01")).toBe(true); for (const changed of [{on_behalf:true},{status:"declined"},{leave_type:"parental" as const}]) expect(movable({...r,...changed},"2027-01-01")).toBe(false); expect(movable(r,"2027-03-25")).toBe(false); });
  it("moving keeps length and boundaries for revalidation", () => { expect(shiftRequest(r,"2027-04-01")).toEqual({from:"2027-04-01",to:"2027-04-06",first:"pm",last:"am"}); });
  it("legacy rows use saved day entries rather than today's hours", () => { expect(requestDays({days:null,day_hours:[{hours:4},{hours:3.75,part:"am"},{hours:3.75,part:"pm"}]})).toBe(2); });
  it("native charge takes precedence", () => { expect(requestDays({days:.5,day_hours:[{hours:4}]})).toBe(.5); });
});
