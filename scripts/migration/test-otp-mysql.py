#!/usr/bin/env python3
"""Exercise atomic OTP consumption on a socket-only MySQL 8.4 sandbox."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mysql", required=True)
    parser.add_argument("--socket", required=True)
    args = parser.parse_args()
    if not args.socket.startswith("/tmp/matoer-mysql-stage3/"):
        parser.error("Only the isolated local test socket is accepted")
    base = [args.mysql, "--no-defaults", "--protocol=SOCKET", f"--socket={args.socket}", "-uroot", "-N"]

    def sql(statement):
        result = subprocess.run(base + ["-e", statement], capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        return result.stdout.strip()

    assert sql("SELECT @@port, VERSION()").startswith("0\t8.4.")
    db = "matoer_mysql_sandbox"
    uid = "00000000-0000-4000-8000-000000000201"
    ids = [f"00000000-0000-4000-8000-{i:012d}" for i in (202, 203, 204)]
    t0 = "2026-12-14 03:00:00.000000"
    t1 = "2026-12-14 03:10:00.000000"

    def redeem(challenge, answer, when=t0):
        return sql(f"SET @ok=0; CALL {db}.auth_redeem_otp('{challenge}','{uid}','login',UNHEX(SHA2('{answer}',256)),'{when}',@ok); SELECT @ok")

    try:
        sql(f"INSERT INTO {db}.auth_user (id,email,display_name,status,created_at) VALUES ('{uid}','otp-test@example.invalid','OTP Test','aktif','{t0}')")
        for challenge in ids:
            sql(f"INSERT INTO {db}.auth_otp_challenge (id,user_id,purpose,code_hash,created_at,expires_at) VALUES ('{challenge}','{uid}','login',UNHEX(SHA2('correct',256)),'{t0}','{t1}')")
        assert redeem(ids[0], "wrong") == "0"
        assert sql(f"SELECT attempts FROM {db}.auth_otp_challenge WHERE id='{ids[0]}'") == "1"
        assert redeem(ids[0], "correct") == "1"
        assert redeem(ids[0], "correct") == "0"
        assert redeem(ids[1], "correct", t1) == "0"
        for _ in range(5):
            assert redeem(ids[1], "wrong") == "0"
        assert redeem(ids[1], "correct") == "0"
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: redeem(ids[2], "correct"), range(2)))
        assert sorted(results) == ["0", "1"], results
        print("PASS MySQL OTP: wrong attempt, one use, expiry, five-attempt lock, concurrent double redemption")
    finally:
        for challenge in ids:
            sql(f"DELETE FROM {db}.auth_otp_challenge WHERE id='{challenge}'")
        sql(f"DELETE FROM {db}.auth_user WHERE id='{uid}'")


if __name__ == "__main__":
    main()
