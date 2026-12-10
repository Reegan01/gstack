import { Copy, Download, Mail, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { copyText, fmt, saveFile } from '@/lib/format'

/** A link to hand to someone outside IATC: copy, WhatsApp, email, optionally a file. */
export function ShareLinkDialog({ open, onOpenChange, link, title, description, subject, intro, file }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  link: string
  title: string
  description: string
  subject: string
  /** Line above the link in the message, e.g. "Open this link to review the price list:" */
  intro: string
  file?: { name: string; data: Blob }
}) {
  const body = `${subject}\n\n${intro}\n${link}`
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea readOnly rows={4} value={link} aria-label="Link" className="font-mono text-[11px]" onFocus={(e) => e.currentTarget.select()} />
        {link.length > 1800 && <p className="text-muted-foreground text-[12px]">This link is long ({fmt(link.length)} characters). Some email apps cut long links; copy it{file ? ' or send the file' : ''} instead.</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => ((await copyText(link)) ? toast.success('Link copied') : toast.error('Copy failed; select the text and copy it'))}>
            <Copy /> Copy link
          </Button>
          <Button variant="outline" asChild>
            <a href={`https://wa.me/?text=${encodeURIComponent(body)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle /> WhatsApp
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
              <Mail /> Email
            </a>
          </Button>
          {file && (
            <Button variant="outline" onClick={() => void saveFile(file.name, file.data)}>
              <Download /> File
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
