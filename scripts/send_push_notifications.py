#!/usr/bin/env python3
"""Send active warehouse notifications directly to browser push endpoints."""

import hashlib
import json
import os
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pywebpush import WebPushException, webpush


OWNER = "PepikVaio"
DATA_REPO = "safina_Warehouse_Data"
DATA_BRANCH = os.environ.get("SAFINA_WAREHOUSE_BRANCH", "main")
API_ROOT = "https://api.github.com"
STATE_PATH = Path(".github/safina-push-state.json")


def required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"Missing required GitHub Actions setting: {name}")
    return value


def read_private_json(path, fallback):
    token = required_env("WAREHOUSE_READ_TOKEN")
    quoted_path = "/".join(urllib.parse.quote(piece, safe="") for piece in path.split("/"))
    url = (
        f"{API_ROOT}/repos/{OWNER}/{DATA_REPO}/contents/{quoted_path}"
        f"?ref={urllib.parse.quote(DATA_BRANCH, safe='')}"
    )
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github.raw+json",
            "Authorization": f"Bearer {token}",
            "User-Agent": "safina-warehouse-push-notifications",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return fallback
        raise RuntimeError(f"Could not read {path} from the private data repository (HTTP {error.code}).") from None
    except (urllib.error.URLError, json.JSONDecodeError, UnicodeDecodeError) as error:
        raise RuntimeError(f"Could not read {path} from the private data repository ({type(error).__name__}).") from None


def read_state():
    try:
        value = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        if isinstance(value, dict) and isinstance(value.get("attempted"), dict):
            return value
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    return {"version": 1, "attempted": {}}


def fingerprint(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def active_reviewer_hashes(users_data):
    return {
        str(user.get("tokenHash", "")).lower()
        for user in users_data.get("users", [])
        if isinstance(user, dict)
        and user.get("role") in {"admin", "write"}
        and user.get("status") not in {"deactive", "removed"}
        and user.get("tokenHash")
    }


def main():
    vapid_subject = required_env("SAFINA_VAPID_SUBJECT")
    app_url = required_env("SAFINA_APP_URL").rstrip("/") + "/?notifications=1"
    private_key = required_env("SAFINA_VAPID_PRIVATE_KEY")
    app_repo = required_env("GITHUB_REPOSITORY")

    notifications_data = read_private_json("notifications.json", {"items": []})
    wishlist_data = read_private_json("wishlist.json", {"items": []})
    subscriptions_data = read_private_json("push-subscriptions.json", {"subscriptions": []})
    users_data = read_private_json("users.json", {"users": []})
    active_wishlist_ids = {
        str(item.get("id")) for item in wishlist_data.get("items", [])
        if isinstance(item, dict) and item.get("id")
    }
    notifications = [
        item for item in notifications_data.get("items", [])
        if isinstance(item, dict)
        and item.get("id")
        and (
            (item.get("kind") == "wishlist"
             and item.get("status") == "active"
             and str(item.get("wishlistItemId", "")) in active_wishlist_ids)
            or (item.get("kind") != "wishlist" and item.get("status") == "pending")
        )
    ]
    allowed_hashes = active_reviewer_hashes(users_data)
    subscriptions = [
        item for item in subscriptions_data.get("subscriptions", [])
        if isinstance(item, dict)
        and str(item.get("tokenHash", "")).lower() in allowed_hashes
        and isinstance(item.get("endpoint"), str)
        and isinstance(item.get("keys"), dict)
        and item["keys"].get("p256dh")
        and item["keys"].get("auth")
    ]
    unique_endpoints = {}
    for subscription in subscriptions:
        unique_endpoints[subscription["endpoint"]] = subscription
    subscriptions = list(unique_endpoints.values())

    if not notifications or not subscriptions:
        print(f"No pending deliveries ({len(notifications)} notifications, {len(subscriptions)} active reviewer devices).")
        return

    state = read_state()
    attempted = state["attempted"]
    now = datetime.now(timezone.utc)
    delivery_count = 0

    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", prefix="safina-vapid-", delete=False) as key_file:
        key_file.write(private_key)
        key_path = key_file.name

    try:
        for notification in notifications:
            notification_id = str(notification["id"])
            if notification.get("kind") == "wishlist":
                title = "Nový požadavek ve Wishlistu"
                body_text = f"{notification.get('requestedBy', 'Uživatel')} žádá: {notification.get('partName', 'náhradní díl')}"
            else:
                movement_type = notification.get("type")
                if movement_type == "in":
                    action = "Příjem"
                elif movement_type == "out":
                    action = "Výdej"
                elif movement_type == "order":
                    action = "Objednávka"
                else:
                    action = "Skladový pohyb"
                title = "Požadavek ke schválení"
                body_text = f"{action}: {notification.get('partName', 'náhradní díl')} · {notification.get('requestedBy', 'Supervisor')}"
            payload = json.dumps({
                "title": title,
                "body": body_text,
                "url": app_url,
                "tag": f"safina-warehouse-{notification_id}",
            }, ensure_ascii=False)
            for subscription in subscriptions:
                endpoint = subscription["endpoint"]
                delivery_key = fingerprint(f"{notification_id}\0{endpoint}")
                if delivery_key in attempted:
                    continue
                try:
                    webpush(
                        subscription_info={
                            "endpoint": endpoint,
                            "keys": subscription["keys"],
                        },
                        data=payload,
                        vapid_private_key=key_path,
                        vapid_claims={"sub": vapid_subject},
                        ttl=60 * 60 * 24,
                    )
                    attempted[delivery_key] = now.isoformat()
                    delivery_count += 1
                except WebPushException as error:
                    status = getattr(getattr(error, "response", None), "status_code", None)
                    if status in {404, 410}:
                        attempted[delivery_key] = now.isoformat()
                        print(f"A device subscription expired (HTTP {status}); it will not be retried for this request.")
                    else:
                        print(f"A push delivery will be retried later (HTTP {status or 'unknown'}).")
                except Exception as error:  # A bad endpoint/key should not stop other recipients.
                    print(f"A push delivery could not be sent ({type(error).__name__}); it will be retried later.")
    finally:
        try:
            os.unlink(key_path)
        except OSError:
            pass

    cutoff = now - timedelta(days=90)
    state["attempted"] = {
        key: stamp for key, stamp in attempted.items()
        if _is_recent(stamp, cutoff)
    }
    STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Sent {delivery_count} push notification(s) from {app_repo}.")


def _is_recent(value, cutoff):
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed >= cutoff
    except (AttributeError, TypeError, ValueError):
        return False


if __name__ == "__main__":
    main()
