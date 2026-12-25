# Deploying on the team's Azure VM

VM: `vm-NASA-web` · resource group `rg-godaemon-prod` · NSG `vm-NASA-web-nsg` · public IP **52.246.252.154** · region westus2.

## 1. Open port 8001 in Azure (once)

Azure blocks every port by default. In the Azure portal: *vm-NASA-web → Networking → Add inbound port rule* →
Destination port **8001**, Protocol **TCP**, Action **Allow**, Priority 1010, Name `allow-spherex-8001`.

Or with the Azure CLI (Cloud Shell):

```bash
az network nsg rule create -g rg-godaemon-prod --nsg-name vm-NASA-web-nsg -n allow-spherex-8001 \
  --priority 1010 --direction Inbound --access Allow --protocol Tcp --destination-port-ranges 8001
```

## 2. Copy the project to the VM and install it as a service

```bash
scp -r spherexview <user>@52.246.252.154:~/        # from your computer
ssh <user>@52.246.252.154
cd ~/spherexview
sudo BIND=127.0.0.1 bash deploy/azure_setup.sh      # behind nginx; without BIND it listens on every interface
```

The write token is created at random and kept in `/etc/spherex-viewer.env` (`sudo cat` it to share it with the team in
private; never commit it). **To change it**: `sudo rm /etc/spherex-viewer.env` and run the script again. An older version
of this repository published a token in `deploy/spherex-viewer.service`: a server that used it must change it.

The service restarts on its own after crashes or reboots. Logs: `journalctl -u spherex-viewer -f`.
Update later: copy the new files over the old ones and run `sudo systemctl restart spherex-viewer`.

Windows Server VM instead: run `run_windows.bat` and allow the port in Windows Firewall:
`netsh advfirewall firewall add rule name="SPHEREx 8001" dir=in action=allow protocol=TCP localport=8001`.

## 3. Pre-compute the test targets on the VM (fast, reliable demo)

```bash
cd ~/spherexview && .venv/bin/python tools/build_benchmarks.py
```

## 4. How teammates use it

* **Directly (recommended):** open http://52.246.252.154:8001 — nothing to install.
* **Local page, Azure server, nothing installed:** double-click `run_frontend_azure.bat` (Windows; needs only
  Python) — it serves `static/` on http://localhost:8002 and points it at the Azure server. Same thing by hand:
  `python -m http.server 8002 --directory static` → http://localhost:8002/index.html?api=http://52.246.252.154:8001
  (`npx serve static` works too). Or set `window._API_BASE_` in `static/config.js`.
* **Local page, Azure server, full local install:** run the viewer locally and open
  `http://localhost:8001/?api=http://52.246.252.154:8001` once; the page remembers it.
  `?api=` (empty) goes back to the local server.
* **Saving candidates on the public server:** in the browser console, once:
  `localStorage.setItem('SPHEREx_TOKEN', '<the token>')`. Without the token, viewing works but
  saving, editing and deleting candidates is refused (so strangers can't wipe them).

## Notes

* Plain `http`: fine for the demo. For `https` put the app behind a reverse proxy (Caddy/nginx) with a domain.
* The VM needs outbound internet to IRSA (irsa.ipac.caltech.edu) and, for catalogues, ESA/CDS mirrors.
* One gunicorn worker on purpose: jobs live in memory (with 2, half of the progress requests answer "unknown job"); 32 threads handle concurrent users and downloads.
