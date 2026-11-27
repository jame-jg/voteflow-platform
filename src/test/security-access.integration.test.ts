import { execFileSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";

type Policy = { tablename: string; cmd: string; qual: string | null; with_check: string | null; roles: string };

// Opt in because these regression checks inspect the connected database.
describe.skipIf(process.env.SECURITY_DB_TESTS !== "1")("selected live access protections", () => {
  let policies: Policy[] = [];
  beforeAll(() => {
    const result = execFileSync("lovable", ["supabase", "query",
      "SELECT tablename, cmd, qual, with_check, roles FROM pg_policies WHERE (schemaname='public' AND tablename IN ('profiles','votes','events','contestants') AND cmd='SELECT') OR (schemaname='storage' AND tablename='objects' AND cmd IN ('INSERT','UPDATE','DELETE'))", "--json"], { encoding: "utf8" });
    policies = JSON.parse(result).rows;
  }, 30000);

  const singlePolicy = (table: string, command: string) => {
    const matches = policies.filter(p => p.tablename === table && p.cmd === command);
    expect(matches).toHaveLength(1); // No permissive sibling can bypass ownership.
    return matches[0];
  };

  it("limits profile reads to their owner or admin", () => {
    const p = singlePolicy("profiles", "SELECT");
    expect(p?.roles).toBe("{authenticated}");
    expect(p?.qual).toMatch(/user_id = .*auth.uid/s);
    expect(p?.qual).toContain("'admin'");
    expect(p?.qual).not.toMatch(/\btrue\b/);
  });
  it("limits individual vote reads to voter, event owner, or admin", () => {
    const p = singlePolicy("votes", "SELECT");
    expect(p?.qual).toMatch(/user_id = .*auth.uid/s);
    expect(p?.qual).toMatch(/organizer_id = .*auth.uid/s);
    expect(p?.qual).toContain("'admin'");
    expect(p?.qual).not.toMatch(/\btrue\b/);
  });
  it("binds uploads to their uploader and organizer or admin role", () => {
    const p = singlePolicy("objects", "INSERT");
    expect(p?.roles).toBe("{authenticated}");
    expect(p?.with_check).toMatch(/owner_id = .*auth.uid/s);
    expect(p?.with_check).toContain("'organizer'");
    expect(p?.with_check).toContain("'admin'");
  });
  it("allows replacing only owned files", () => {
    const p = singlePolicy("objects", "UPDATE");
    expect(p?.qual).toMatch(/owner_id = .*auth.uid/s);
  });
  it("prevents transferring a replaced file to another owner", () => {
    const p = singlePolicy("objects", "UPDATE");
    expect(p?.with_check).toMatch(/owner_id = .*auth.uid/s);
  });
  it("allows deleting only owned files", () => {
    const p = singlePolicy("objects", "DELETE");
    expect(p?.qual).toMatch(/owner_id = .*auth.uid/s);
  });
  it("shows visitors only approved events", () => {
    const p = singlePolicy("events", "SELECT");
    expect(p?.qual).toMatch(/status = 'active'/);
    expect(p?.qual).toMatch(/auth\.uid\(\) = organizer_id/);
    expect(p?.qual).toContain("'admin'");
    expect(p?.qual).not.toMatch(/\btrue\b/);
  });
  it("shows contestants only when their event is visible", () => {
    const p = singlePolicy("contestants", "SELECT");
    expect(p?.qual).toMatch(/from events e/i);
    expect(p?.qual).toMatch(/e\.status = 'active'/);
    expect(p?.qual).toMatch(/auth\.uid\(\) = e\.organizer_id/);
    expect(p?.qual).toContain("'admin'");
    expect(p?.qual).not.toMatch(/\btrue\b/);
  });
});