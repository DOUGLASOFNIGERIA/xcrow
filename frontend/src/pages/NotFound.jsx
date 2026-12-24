import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/Logo.jsx';

export default function NotFound() {
  return (
    <div className="standalone-center">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}
      >
        <Logo size={34} />
        <motion.h1
          className="gradient-text"
          style={{ fontSize: 'clamp(64px, 12vw, 120px)', lineHeight: 1 }}
          animate={{ y: [0, -8, 0] }}
          transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
        >
          404
        </motion.h1>
        <p className="muted" style={{ maxWidth: 380 }}>
          This page slipped out of escrow. The link may be broken, or the page was moved.
        </p>
        <Link to="/" className="btn btn-primary">
          <ArrowLeft size={15} /> Back to XCROW
        </Link>
      </motion.div>
    </div>
  );
}
