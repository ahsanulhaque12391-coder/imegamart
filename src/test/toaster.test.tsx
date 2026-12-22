import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Toaster, toast } from '@/components/ui/sonner';

describe('the late toaster (App.tsx mounts it after load or the first tap)', () => {
  it('shows what was said before it was there, as it was said', async () => {
    toast.success('Added to cart', { action: { label: 'View cart', onClick: () => undefined } });
    render(<Toaster />);
    const message = await screen.findByText('Added to cart');
    expect(message.closest('[data-sonner-toast]')).toHaveAttribute('data-type', 'success');
    expect(screen.getByRole('button', { name: 'View cart' })).toBeInTheDocument();
    expect(screen.getAllByText('Added to cart')).toHaveLength(1);
  });

  it('leaves out a message that was closed before it was there', async () => {
    const closed = toast.success('Old message');
    toast.dismiss(closed);
    toast.success('New message');
    render(<Toaster />);
    await screen.findByText('New message');
    expect(screen.queryByText('Old message')).not.toBeInTheDocument();
  });

  it('shows a later message once', async () => {
    render(<Toaster />);
    act(() => { toast.error('Stock limit reached'); });
    await waitFor(() => expect(screen.getAllByText('Stock limit reached')).toHaveLength(1));
  });
});
