import React from "react";
import "./receipt.css";

function Paper({ back = false }) {
  return (
    <div className={`receipt-art__paper receipt-art__paper--${back ? "back" : "front"}`}>
      <div className="receipt-art__heading"><b>₹</b><i /></div>
      <div className="receipt-art__rule" />
      <div className="receipt-art__items">
        <i /><i /><i /><i /><i /><i />
      </div>
      <div className="receipt-art__rule" />
      <div className="receipt-art__total"><i /><b /></div>
      <div className="receipt-art__barcode" />
    </div>
  );
}

export default function ReceiptArt() {
  return (
    <div className="receipt-art" aria-hidden="true">
      <div className="receipt-art__stage">
        <span className="receipt-art__orbit" />
        <span className="receipt-art__spark receipt-art__spark--one" />
        <span className="receipt-art__spark receipt-art__spark--two" />
        <span className="receipt-art__spark receipt-art__spark--three" />
        <Paper back />
        <Paper />
      </div>
    </div>
  );
}
