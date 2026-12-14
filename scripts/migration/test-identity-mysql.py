#!/usr/bin/env python3
"""Synthetic negative-access checks for the isolated MySQL identity schema."""
import argparse
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mysql", required=True)
    parser.add_argument("--socket", required=True)
    args = parser.parse_args()
    if not args.socket.startswith("/tmp/matoer-mysql-stage3/"):
        parser.error("Only the local isolated test socket is accepted")
    base = [args.mysql, "--no-defaults", "--protocol=SOCKET", f"--socket={args.socket}", "-uroot", "-N"]

    def sql(statement, reject=False):
        result = subprocess.run(base + ["-e", statement], capture_output=True, text=True)
        assert (result.returncode != 0) if reject else (result.returncode == 0), result.stderr or statement
        return result.stdout.strip()

    assert sql("SELECT @@port, VERSION()") .startswith("0\t8.4.")
    db = "matoer_mysql_sandbox"
    user = "00000000-0000-4000-8000-000000000101"
    assignment = "00000000-0000-4000-8000-000000000102"
    session = "00000000-0000-4000-8000-000000000103"
    other = "00000000-0000-4000-8000-000000000104"
    t0 = "2026-12-14 00:00:00.000000"
    t1 = "2026-12-15 00:00:00.000000"
    try:
        sql(f"INSERT INTO {db}.auth_user (id,email,display_name,status,created_at) VALUES ('{user}','test-only@example.invalid','Test Only','aktif','{t0}')")
        sql(f"INSERT INTO {db}.auth_assignment (id,user_id,role,scope_type,created_at) VALUES ('{assignment}','{user}','owner','global','{t0}')")
        sql(f"INSERT INTO {db}.auth_session (id,user_id,token_hash,created_at,expires_at) VALUES ('{session}','{user}',UNHEX(SHA2('synthetic-token',256)),'{t0}','{t1}')")
        assert sql(f"SELECT COUNT(*) FROM {db}.auth_user u JOIN {db}.auth_session s ON s.user_id=u.id JOIN {db}.auth_assignment a ON a.user_id=u.id WHERE u.id='{user}' AND u.status='aktif' AND s.revoked_at IS NULL AND s.expires_at>'{t0}'") == "1"
        sql(f"INSERT INTO {db}.auth_assignment (id,user_id,role,scope_type,created_at) VALUES ('{other}','{user}','owner','global','{t0}')", True)
        sql(f"INSERT INTO {db}.auth_assignment (id,user_id,role,scope_type,created_at) VALUES ('{other}','{user}','mitra','outlet','{t0}')", True)
        sql(f"INSERT INTO {db}.auth_assignment (id,user_id,role,scope_type,created_at) VALUES ('{other}','{user}','not_a_role','global','{t0}')", True)
        sql(f"INSERT INTO {db}.auth_session (id,user_id,token_hash,created_at,expires_at) VALUES ('{other}','{user}',UNHEX(SHA2('synthetic-token-2',256)),'{t1}','{t0}')", True)
        sql(f"UPDATE {db}.auth_user SET status='nonaktif' WHERE id='{user}'")
        assert sql(f"SELECT COUNT(*) FROM {db}.auth_user u JOIN {db}.auth_session s ON s.user_id=u.id WHERE u.id='{user}' AND u.status='aktif' AND s.revoked_at IS NULL") == "0"
        sql(f"UPDATE {db}.auth_user SET status='aktif' WHERE id='{user}'")
        sql(f"UPDATE {db}.auth_session SET revoked_at='{t0}' WHERE id='{session}'")
        assert sql(f"SELECT COUNT(*) FROM {db}.auth_session WHERE id='{session}' AND revoked_at IS NULL") == "0"
        print("PASS MySQL identity: global uniqueness, role/scope checks, session expiry, disabled account, revoked session")
    finally:
        sql(f"DELETE FROM {db}.auth_session WHERE id='{session}'")
        sql(f"DELETE FROM {db}.auth_assignment WHERE id='{assignment}'")
        sql(f"DELETE FROM {db}.auth_user WHERE id='{user}'")


if __name__ == "__main__":
    main()
