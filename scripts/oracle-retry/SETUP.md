# Oracle Server Hourly Retry & Status Tracker

Automatically retries your saved **Oracle Resource Manager Stack** every 45 minutes until `VM.Standard.A1.Flex` capacity opens up, and updates the status table in the repo's main `README.md` (and in `out/dashboard.html` for local viewing).


---

## Option 1 â€” Run Hourly in the Cloud via GitHub Actions (Recommended once connected)

> **Important:** This lives in its own **private** repo (`oracle-retry`), separate from the website code. Never commit keys, passwords, or `.env*` files.

1. **Private GitHub repository** `oracle-server` (local copy at `C:\dev\oracle-retry`), created and pushed with:
   ```powershell
   git remote add origin https://github.com/aakashjain757-a11y/oracle-server.git; git push -u origin main
   ```
2. **Add 6 Repository Secrets** in GitHub (`Settings â†’ Secrets and variables â†’ Actions â†’ New repository secret`):
   - `OCI_STACK_ID` â€” your Stack OCID (`ocid1.ormstack...`)
   - `OCI_CLI_USER` â€” your Oracle User OCID (`ocid1.user...`)
   - `OCI_CLI_TENANCY` â€” your Tenancy OCID (`ocid1.tenancy...`)
   - `OCI_CLI_REGION` â€” your Oracle Home Region (e.g. `ap-mumbai-1`, `ap-singapore-1`, `eu-frankfurt-1`)
   - `OCI_CLI_FINGERPRINT` â€” your OCI API key fingerprint
   - `OCI_CLI_KEY` â€” contents of your private API key (`.pem`)
3. **Done!** [`.github/workflows/oracle-retry.yml`](../../.github/workflows/oracle-retry.yml) will automatically run **every 45 minutes** (even while your PC is off), update this `README.md` with today's tries, total tries, and whether you got the server, and stop retrying once `Got the Server?` becomes **YES**. You can also click **Run workflow** manually under GitHub's **Actions** tab anytime.

---

## Option 2 â€” Run Locally on Your Windows PC

1. Install Oracle's official CLI and configure credentials once:
   ```powershell
   winget install Oracle.OCI
   oci setup config
   ```
   Upload `~/.oci/oci_api_key_public.pem` under Oracle Console â†’ **Profile â†’ User Settings â†’ API Keys**.
2. Create `C:\dev\oracle-retry\.env.oracle-retry` (ignored by Git):
   ```env
   OCI_STACK_ID=ocid1.ormstack.oc1.REPLACE_WITH_YOUR_STACK_OCID
   ```
3. Run hourly in PowerShell:
   ```powershell
   node scripts/oracle-retry/retry-stack.mjs --loop
   ```
   And open `scripts/oracle-retry/out/dashboard.html` in your browser!

---

## Before Clicking Create on Your Stack (Checklist)

- **Save as Stack form:** Leave Working directory & Custom providers default, Name `lunarclub-a1-stack`, Compartment: your root compartment, Terraform `1.5.x`.
- **Public IPv4 check:** Make sure your Stack's Networking variables use a **Public Subnet** (created via **VCN Wizard â†’ Create VCN with Internet Connectivity**) with Public IP assignment enabled.
