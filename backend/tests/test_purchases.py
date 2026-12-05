"""Purchase bills record money out and do not change stock or customer udhari."""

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
