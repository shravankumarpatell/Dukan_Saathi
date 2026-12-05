"""Purchase bills record money out.

A ticked dispatch leaves stock as it is. With no dispatch ticked, the bill adds
that stock once and links the new dispatch.
"""

from tests.conftest import auth_header
from tests.test_routers_transactions import _create_customer, _create_product, _create_shop


def test_purchase_reduces_money_not_stock(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    product = _create_product(client, headers, stockQty=10, sellPrice=80)
    customer = _create_customer(client, headers, name="Geeta")

    res = client.post(
        "/api/purchases",
        json={
            "supplierName": "Kajaria Depot",
            "supplierBillNo": "KD-19",
            "gstEnabled": False,
            "items": [
                {"name": "White tile", "qty": 4, "rate": 50},
                {"name": "Grout", "qty": 2, "rate": 25},
            ],
            "payments": [
                {"mode": "cash", "amount": 150},
                {"mode": "online", "amount": 50},
            ],
        },
        headers=headers,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["type"] == "purchase"
    assert body["invoiceNo"].startswith("PUR")
    assert body["customerName"] == "Kajaria Depot"
    assert body["siteNote"] == "KD-19"
    assert body["customerId"] is None
    assert body["grandTotal"] == 250
    assert body["amountPaid"] == 200
    assert body["amountPending"] == 50
    assert body["items"][0]["productId"] is None
    assert all(item["productId"] is None for item in body["items"])

    stock = client.get("/api/products", headers=headers).json()
    saved = next(p for p in stock if p["id"] == product["id"])
    assert saved["stockQty"] == 10

    people = client.get("/api/customers", headers=headers).json()
    geeta = next(c for c in people if c["id"] == customer["id"])
    assert geeta["totalPending"] == 0
    assert all(c["name"] != "Kajaria Depot" for c in people)

    other_headers, _other = auth_header()
    _create_shop(client, other_headers)
    hidden = client.get(f"/api/invoices/{body['id']}", headers=other_headers)
    assert hidden.status_code == 404


def test_purchase_keeps_printed_paise(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    res = client.post(
        "/api/purchases",
        json={
            "supplierName": "Somany",
            "items": [{"name": "Basin", "qty": 1, "rate": 100.4}],
            "payments": [{"mode": "cash", "amount": 100.4}],
        },
        headers=headers,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["grandTotal"] == 100.4
    assert body["roundOff"] == 0
    assert body["amountPending"] == 0


def test_dispatch_links_to_purchase_without_moving_stock(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)

    bulk = client.post(
        "/api/products/bulk",
        json={
            "rows": [{"name": "Ivory 600", "qty": 12, "unit": "box", "price": 40}],
            "dispatch": {
                "supplierName": "Kajaria",
                "challanNo": "CH-9",
                "vehicleNo": "rj46ua0249",
            },
        },
        headers=headers,
    )
    assert bulk.status_code == 201, bulk.text
    stock = client.get("/api/products", headers=headers).json()
    item = next(p for p in stock if p["name"] == "Ivory 600")
    assert item["stockQty"] == 12

    listed = client.get("/api/purchases/dispatches", headers=headers)
    assert listed.status_code == 200, listed.text
    rows = listed.json()
    assert len(rows) == 1
    disp = rows[0]
    assert disp["supplierName"] == "Kajaria"
    assert disp["challanNo"] == "CH-9"
    assert disp["vehicleNo"] == "RJ46UA0249"
    assert disp["lineCount"] == 1
    assert disp["qtyTotal"] == 12
    assert disp["productNames"] == ["Ivory 600"]
    assert disp["links"] == []

    first = client.post(
        "/api/purchases",
        json={
            "supplierName": "Kajaria Ceramics",
            "items": [{"name": "Tiles", "qty": 1, "rate": 1000}],
            "payments": [{"mode": "cash", "amount": 500}],
            "dispatchIds": [disp["id"], disp["id"]],
        },
        headers=headers,
    )
    assert first.status_code == 201, first.text
    still = next(
        p for p in client.get("/api/products", headers=headers).json() if p["id"] == item["id"]
    )
    assert still["stockQty"] == 12

    second = client.post(
        "/api/purchases",
        json={
            "supplierName": "Kajaria",
            "items": [{"name": "Balance", "qty": 1, "rate": 200}],
            "dispatchIds": [disp["id"]],
        },
        headers=headers,
    )
    assert second.status_code == 201, second.text
    again = client.get("/api/purchases/dispatches", headers=headers).json()[0]
    assert len(again["links"]) == 2
    assert {link["invoiceNo"] for link in again["links"]} == {
        first.json()["invoiceNo"],
        second.json()["invoiceNo"],
    }
    final = next(
        p for p in client.get("/api/products", headers=headers).json() if p["id"] == item["id"]
    )
    assert final["stockQty"] == 12

    other_headers, _other = auth_header()
    _create_shop(client, other_headers)
    denied = client.post(
        "/api/purchases",
        json={
            "supplierName": "Other",
            "items": [{"name": "X", "qty": 1, "rate": 10}],
            "dispatchIds": [disp["id"]],
        },
        headers=other_headers,
    )
    assert denied.status_code == 400, denied.text


_TINY_PNG = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def test_purchase_keeps_bill_file_and_linked_products(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    bulk = client.post(
        "/api/products/bulk",
        json={
            "rows": [{"name": "Basin white", "qty": 3, "unit": "piece", "size": "18 inch"}],
            "dispatch": {"supplierName": "Hindware", "challanNo": "HW-2"},
        },
        headers=headers,
    )
    assert bulk.status_code == 201, bulk.text
    dispatch_id = client.get("/api/purchases/dispatches", headers=headers).json()[0]["id"]

    saved = client.post(
        "/api/purchases",
        json={
            "supplierName": "Hindware",
            "supplierBillNo": "B-44",
            "items": [{"name": "Sanitary", "qty": 1, "rate": 800}],
            "dispatchIds": [dispatch_id],
            "document": {
                "filename": "folder/hindware.png",
                "mimeType": "image/png",
                "base64": _TINY_PNG,
            },
        },
        headers=headers,
    )
    assert saved.status_code == 201, saved.text
    purchase_id = saved.json()["id"]
    stock = next(p for p in client.get("/api/products", headers=headers).json() if p["name"] == "Basin white")
    assert stock["stockQty"] == 3

    detail = client.get(f"/api/purchases/{purchase_id}", headers=headers)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["documentName"] == "hindware.png"
    assert body["mimeType"] == "image/png"
    assert body["dispatches"][0]["challanNo"] == "HW-2"
    assert body["dispatches"][0]["lines"][0]["name"] == "Basin white"
    assert body["dispatches"][0]["lines"][0]["qty"] == 3

    filed = client.get(f"/api/purchases/{purchase_id}/file", headers=headers)
    assert filed.status_code == 200, filed.text
    assert filed.headers["content-type"].startswith("image/png")
    assert filed.content.startswith(b"\x89PNG")

    other_headers, _other = auth_header()
    _create_shop(client, other_headers)
    hidden = client.get(f"/api/purchases/{purchase_id}", headers=other_headers)
    assert hidden.status_code == 404
    hidden_file = client.get(f"/api/purchases/{purchase_id}/file", headers=other_headers)
    assert hidden_file.status_code == 404


def test_purchase_rejects_overpay(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    res = client.post(
        "/api/purchases",
        json={
            "supplierName": "Somany",
            "items": [{"name": "Basin", "qty": 1, "rate": 100}],
            "payments": [{"mode": "cash", "amount": 150}],
        },
        headers=headers,
    )
    assert res.status_code == 400, res.text


def test_ticked_dispatch_saves_total_and_leaves_stock(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    bulk = client.post(
        "/api/products/bulk",
        json={
            "rows": [{"name": "Ivory 600", "qty": 12, "unit": "box", "price": 40}],
            "dispatch": {"supplierName": "Shree Ram", "challanNo": "DC-1"},
        },
        headers=headers,
    )
    assert bulk.status_code == 201, bulk.text
    dispatch_id = client.get("/api/purchases/dispatches", headers=headers).json()[0]["id"]

    saved = client.post(
        "/api/purchases",
        json={
            "supplierName": "Shree Ram",
            "supplierBillNo": "SRC-1",
            "gstEnabled": True,
            "gstRate": 18,
            "items": [{"name": "Bill total", "qty": 1, "rate": 1000}],
            "payments": [{"mode": "cash", "amount": 200}],
            "dispatchIds": [dispatch_id],
            "stockRows": [{"name": "Should not land", "qty": 5, "unit": "box", "price": 10}],
        },
        headers=headers,
    )
    assert saved.status_code == 201, saved.text
    body = saved.json()
    assert [item["name"] for item in body["items"]] == ["Bill total"]
    assert body["subtotal"] == 1000
    assert body["grandTotal"] == 1180

    stock = client.get("/api/products", headers=headers).json()
    ivory = next(p for p in stock if p["name"] == "Ivory 600")
    assert ivory["stockQty"] == 12
    assert all(p["name"] != "Should not land" for p in stock)

    detail = client.get(f"/api/purchases/{body['id']}", headers=headers).json()
    assert detail["dispatches"][0]["id"] == dispatch_id
    assert detail["dispatches"][0]["lines"][0]["name"] == "Ivory 600"


def test_purchase_without_dispatch_adds_stock_once(client):
    headers, _uid = auth_header()
    _create_shop(client, headers)
    _create_product(client, headers, name="Old tile", stockQty=2, sellPrice=30)

    saved = client.post(
        "/api/purchases",
        json={
            "supplierName": "Alfanso",
            "supplierBillNo": "77",
            "vehicleNo": "RJ-19GE-8363",
            "items": [
                {"name": "Antico Camel", "qty": 4, "rate": 50},
                {"name": "Old tile", "qty": 3, "rate": 30},
            ],
            "payments": [{"mode": "online", "amount": 100}],
            "stockRows": [
                {
                    "name": "Antico Camel",
                    "code": "AC1",
                    "company": "ALFANSO",
                    "size": "600x600",
                    "unit": "box",
                    "category": "tiles",
                    "qty": 4,
                    "price": 50,
                },
                {"name": "Old tile", "qty": 3, "unit": "box", "price": 30},
            ],
        },
        headers=headers,
    )
    assert saved.status_code == 201, saved.text
    body = saved.json()
    assert [item["name"] for item in body["items"]] == ["Antico Camel", "Old tile"]
    assert body["grandTotal"] == 290
    assert body["amountPaid"] == 100

    stock = client.get("/api/products", headers=headers).json()
    added = next(p for p in stock if p["name"] == "Antico Camel")
    assert added["stockQty"] == 4
    assert added["code"] == "AC1"
    old = next(p for p in stock if p["name"] == "Old tile")
    assert old["stockQty"] == 5

    detail = client.get(f"/api/purchases/{body['id']}", headers=headers).json()
    assert len(detail["dispatches"]) == 1
    linked = detail["dispatches"][0]
    assert linked["supplierName"] == "Alfanso"
    assert linked["challanNo"] == "77"
    assert linked["vehicleNo"] == "RJ19GE8363"
    assert {line["name"] for line in linked["lines"]} == {"Antico Camel", "Old tile"}
    assert sum(line["qty"] for line in linked["lines"]) == 7

    again = client.post(
        "/api/purchases",
        json={
            "supplierName": "Alfanso",
            "items": [{"name": "Bill total", "qty": 1, "rate": 290}],
            "dispatchIds": [linked["id"]],
        },
        headers=headers,
    )
    assert again.status_code == 201, again.text
    stock_after = client.get("/api/products", headers=headers).json()
    assert next(p for p in stock_after if p["name"] == "Antico Camel")["stockQty"] == 4
    assert next(p for p in stock_after if p["name"] == "Old tile")["stockQty"] == 5
