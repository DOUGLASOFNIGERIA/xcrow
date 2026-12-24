import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Timer } from 'lucide-react';
import {
  Avatar, CurrencyMark, StatusBadge,
} from './ui.jsx';
import { useCurrencies } from '../state.jsx';
import { deadlineInfo, formatAmount } from '../lib.js';

export default function EscrowCard({ escrow, index = 0 }) {
  const { byCode } = useCurrencies();
  const navigate = useNavigate();
  const currency = byCode[escrow.currency];
  const counterparty = escrow.role === 'seller' ? escrow.buyer : escrow.seller;
  const deadline = deadlineInfo(escrow.deadlineAt);
  const counterpartyName = counterparty?.name || escrow.sellerEmail;

  return (
    <motion.button
      type="button"
      className="escrow-card card"
      onClick={() => navigate(`/app/escrows/${escrow.id}`)}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.05, 0.4), duration: 0.4 }}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985 }}
    >
      <div className="row-between">
        <StatusBadge status={escrow.status} />
        <span className="mono faint" style={{ fontSize: 10.5 }}>{escrow.reference}</span>
      </div>
      <h3>{escrow.title}</h3>
      <div className="escrow-card-amount">
        <CurrencyMark currency={currency} size={26} />
        <strong>{formatAmount(escrow.amount, currency)}</strong>
        <span>{escrow.currency}</span>
      </div>
      <div className="row-between escrow-card-foot">
        <span className="row" style={{ gap: 7 }}>
          <Avatar name={counterpartyName} size="sm" color={counterparty?.avatarColor || '#7c5cff'} />
          <span className="faint" style={{ fontSize: 11.5, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {counterpartyName}
          </span>
        </span>
        {deadline && (
          <span className={`deadline ${deadline.overdue ? 'overdue' : ''}`}>
            <Timer size={11} />
            {deadline.overdue ? 'Overdue' : deadline.label}
          </span>
        )}
      </div>
    </motion.button>
  );
}
