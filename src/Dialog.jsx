import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
export default function Dialog({ children, title, close }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="modalhead">
          <h2>{title}</h2>
          <button aria-label="Close" className="iconbtn" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
