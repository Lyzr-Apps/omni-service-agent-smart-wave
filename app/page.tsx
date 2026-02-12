'use client'

import { useState, useEffect, useRef } from 'react'
import { FiMessageCircle, FiPhone, FiSend, FiMic, FiMicOff, FiX, FiChevronLeft, FiMenu, FiUpload, FiFile, FiTrash2, FiChevronDown, FiChevronUp, FiClock, FiMessageSquare } from 'react-icons/fi'
import { callAIAgent } from '@/lib/aiAgent'
import { uploadAndTrainDocument, getDocuments, deleteDocument } from '@/lib/ragKnowledgeBase'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'

// Agent IDs
const CHAT_AGENT_ID = '698e0ea6f6c5f9fbd0bf0520'
const VOICE_AGENT_ID = '698e0edb48eff0badfdf1aa9'
const RAG_ID = '698e0e979cd132f4b7b4d5ec'

// Types
type View = 'landing' | 'chat' | 'voice' | 'history'
type VoiceState = 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'ended'

interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  content: string
  confidence?: string
  sources?: string
  timestamp: number
}

interface VoiceTranscript {
  role: 'user' | 'agent'
  text: string
  timestamp: number
}

interface Conversation {
  id: string
  channel: 'chat' | 'voice'
  timestamp: number
  messages: ChatMessage[] | VoiceTranscript[]
  duration?: number
}

// Markdown renderer
function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

export default function Home() {
  // View state
  const [currentView, setCurrentView] = useState<View>('landing')
  const [showKnowledgeBase, setShowKnowledgeBase] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const chatScrollRef = useRef<HTMLDivElement>(null)

  // Voice state
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceTranscripts, setVoiceTranscripts] = useState<VoiceTranscript[]>([])
  const [isMuted, setIsMuted] = useState(false)
  const [showTranscript, setShowTranscript] = useState(true)
  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const isMutedRef = useRef(false)
  const nextPlayTimeRef = useRef(0)
  const sessionIdRef = useRef<string>('')
  const voiceStartTimeRef = useRef<number>(0)

  // Knowledge base state
  const [uploadingFile, setUploadingFile] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')
  const [documents, setDocuments] = useState<any[]>([])
  const [loadingDocs, setLoadingDocs] = useState(false)

  // History state
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [historyFilter, setHistoryFilter] = useState<'all' | 'chat' | 'voice'>('all')
  const [expandedConvId, setExpandedConvId] = useState<string | null>(null)

  // Sample data state
  const [useSampleData, setUseSampleData] = useState(false)

  // Load conversations from localStorage
  useEffect(() => {
    const stored = localStorage.getItem('conversations')
    if (stored) {
      setConversations(JSON.parse(stored))
    }
  }, [])

  // Save conversations to localStorage
  const saveConversation = (conv: Conversation) => {
    const updated = [conv, ...conversations]
    setConversations(updated)
    localStorage.setItem('conversations', JSON.stringify(updated))
  }

  // Auto-scroll chat
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [chatMessages])

  // Load sample data
  useEffect(() => {
    if (useSampleData && currentView === 'landing') {
      // Preload sample conversations
      const sampleConvs: Conversation[] = [
        {
          id: 'sample-1',
          channel: 'chat',
          timestamp: Date.now() - 3600000,
          messages: [
            { id: '1', role: 'user', content: 'What are your business hours?', timestamp: Date.now() - 3600000 },
            { id: '2', role: 'agent', content: 'We are open Monday-Friday 9am-6pm EST, and Saturday 10am-4pm EST. We are closed on Sundays.', confidence: 'High', sources: 'Business hours policy document', timestamp: Date.now() - 3599000 }
          ]
        },
        {
          id: 'sample-2',
          channel: 'voice',
          timestamp: Date.now() - 7200000,
          messages: [
            { role: 'user', text: 'I need help with my recent order', timestamp: Date.now() - 7200000 },
            { role: 'agent', text: 'I would be happy to help you with your order. Could you please provide your order number?', timestamp: Date.now() - 7199000 }
          ],
          duration: 180
        }
      ]
      if (conversations.length === 0) {
        setConversations(sampleConvs)
      }
    }
  }, [useSampleData, currentView])

  // Chat functions
  const handleSendChat = async () => {
    if (!chatInput.trim() || chatLoading) return

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: chatInput,
      timestamp: Date.now()
    }

    setChatMessages(prev => [...prev, userMessage])
    setChatInput('')
    setChatLoading(true)

    try {
      const result = await callAIAgent(chatInput, CHAT_AGENT_ID)

      if (result?.success && result?.response?.result) {
        const agentData = result.response.result
        const agentMessage: ChatMessage = {
          id: (Date.now() + 1).toString(),
          role: 'agent',
          content: agentData?.answer ?? 'I apologize, but I could not generate a response.',
          confidence: agentData?.confidence,
          sources: agentData?.sources_used,
          timestamp: Date.now()
        }
        setChatMessages(prev => [...prev, agentMessage])
      } else {
        const errorMessage: ChatMessage = {
          id: (Date.now() + 1).toString(),
          role: 'agent',
          content: 'I apologize, but I encountered an error processing your request. Please try again.',
          timestamp: Date.now()
        }
        setChatMessages(prev => [...prev, errorMessage])
      }
    } catch (error) {
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'agent',
        content: 'I apologize, but I encountered a connection error. Please check your connection and try again.',
        timestamp: Date.now()
      }
      setChatMessages(prev => [...prev, errorMessage])
    }

    setChatLoading(false)
  }

  const handleEndChat = () => {
    if (chatMessages.length > 0) {
      const conv: Conversation = {
        id: Date.now().toString(),
        channel: 'chat',
        timestamp: Date.now(),
        messages: chatMessages
      }
      saveConversation(conv)
    }
    setChatMessages([])
    setCurrentView('landing')
  }

  // Voice functions
  const startVoiceCall = async () => {
    try {
      setVoiceState('connecting')
      voiceStartTimeRef.current = Date.now()

      // Step 1: Initialize session
      const sessionRes = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: VOICE_AGENT_ID })
      })

      if (!sessionRes.ok) {
        throw new Error('Failed to start voice session')
      }

      const sessionData = await sessionRes.json()
      const wsUrl = sessionData?.wsUrl
      const sampleRate = sessionData?.audioConfig?.sampleRate ?? 24000
      sessionIdRef.current = sessionData?.sessionId ?? ''

      if (!wsUrl) {
        throw new Error('No WebSocket URL received')
      }

      // Step 2: Request microphone
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      // Step 3: Setup audio context
      const audioContext = new AudioContext({ sampleRate })
      audioContextRef.current = audioContext

      // Step 4: Connect WebSocket
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        setVoiceState('listening')
        setupAudioProcessing(stream, audioContext, sampleRate)
      }

      ws.onmessage = async (event) => {
        const msg = JSON.parse(event.data)

        if (msg.type === 'transcript') {
          const transcriptEntry: VoiceTranscript = {
            role: 'user',
            text: msg.text ?? '',
            timestamp: Date.now()
          }
          setVoiceTranscripts(prev => [...prev, transcriptEntry])
        } else if (msg.type === 'thinking') {
          setVoiceState('processing')
        } else if (msg.type === 'audio' && msg.audio) {
          setVoiceState('speaking')
          await playAudioChunk(msg.audio, audioContext)
        } else if (msg.type === 'agent_response' && msg.text) {
          const agentTranscript: VoiceTranscript = {
            role: 'agent',
            text: msg.text,
            timestamp: Date.now()
          }
          setVoiceTranscripts(prev => [...prev, agentTranscript])
        } else if (msg.type === 'clear') {
          setVoiceState('listening')
        } else if (msg.type === 'error') {
          console.error('Voice error:', msg.message)
        }
      }

      ws.onerror = (error) => {
        console.error('WebSocket error:', error)
        setVoiceState('ended')
      }

      ws.onclose = () => {
        setVoiceState('ended')
        cleanup()
      }

    } catch (error) {
      console.error('Voice call error:', error)
      setVoiceState('ended')
      cleanup()
    }
  }

  const setupAudioProcessing = (stream: MediaStream, audioContext: AudioContext, sampleRate: number) => {
    const source = audioContext.createMediaStreamSource(stream)
    const processor = audioContext.createScriptProcessor(4096, 1, 1)
    processorRef.current = processor

    processor.onaudioprocess = (e) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return
      if (isMutedRef.current) return

      const inputData = e.inputBuffer.getChannelData(0)
      const pcm16 = new Int16Array(inputData.length)

      for (let i = 0; i < inputData.length; i++) {
        const s = Math.max(-1, Math.min(1, inputData[i]))
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF
      }

      const base64Audio = btoa(String.fromCharCode.apply(null, Array.from(new Uint8Array(pcm16.buffer))))

      wsRef.current.send(JSON.stringify({
        type: 'audio',
        audio: base64Audio,
        sampleRate
      }))
    }

    // Connect to silent gain to avoid echo
    const silentGain = audioContext.createGain()
    silentGain.gain.value = 0
    silentGain.connect(audioContext.destination)

    source.connect(processor)
    processor.connect(silentGain)
  }

  const playAudioChunk = async (base64Audio: string, audioContext: AudioContext) => {
    try {
      const binaryString = atob(base64Audio)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }

      const audioBuffer = await audioContext.decodeAudioData(bytes.buffer)
      const sourceNode = audioContext.createBufferSource()
      sourceNode.buffer = audioBuffer
      sourceNode.connect(audioContext.destination)

      const now = audioContext.currentTime
      const startTime = Math.max(now, nextPlayTimeRef.current)
      sourceNode.start(startTime)
      nextPlayTimeRef.current = startTime + audioBuffer.duration

    } catch (error) {
      console.error('Audio playback error:', error)
    }
  }

  const toggleMute = () => {
    const newMuted = !isMuted
    setIsMuted(newMuted)
    isMutedRef.current = newMuted
  }

  const endVoiceCall = () => {
    if (wsRef.current) {
      wsRef.current.close()
    }

    if (voiceTranscripts.length > 0) {
      const duration = Math.floor((Date.now() - voiceStartTimeRef.current) / 1000)
      const conv: Conversation = {
        id: Date.now().toString(),
        channel: 'voice',
        timestamp: Date.now(),
        messages: voiceTranscripts,
        duration
      }
      saveConversation(conv)
    }

    cleanup()
    setVoiceTranscripts([])
    setVoiceState('idle')
    setCurrentView('landing')
  }

  const cleanup = () => {
    if (processorRef.current) {
      processorRef.current.disconnect()
      processorRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
    if (audioContextRef.current) {
      audioContextRef.current.close()
      audioContextRef.current = null
    }
    nextPlayTimeRef.current = 0
  }

  // Knowledge base functions
  const loadDocuments = async () => {
    setLoadingDocs(true)
    try {
      const docs = await getDocuments(RAG_ID)
      setDocuments(Array.isArray(docs) ? docs : [])
    } catch (error) {
      console.error('Error loading documents:', error)
      setDocuments([])
    }
    setLoadingDocs(false)
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingFile(true)
    setUploadError('')
    setUploadSuccess('')

    try {
      await uploadAndTrainDocument(RAG_ID, file)
      setUploadSuccess(`Successfully uploaded ${file.name}`)
      loadDocuments()
    } catch (error) {
      setUploadError(`Failed to upload ${file.name}: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }

    setUploadingFile(false)
    e.target.value = ''
  }

  const handleDeleteDocument = async (docId: string) => {
    try {
      await deleteDocument(RAG_ID, docId)
      loadDocuments()
    } catch (error) {
      console.error('Error deleting document:', error)
    }
  }

  useEffect(() => {
    if (showKnowledgeBase) {
      loadDocuments()
    }
  }, [showKnowledgeBase])

  // Start chat with welcome message
  const handleStartChat = () => {
    setCurrentView('chat')
    if (chatMessages.length === 0 && !useSampleData) {
      const welcomeMessage: ChatMessage = {
        id: 'welcome',
        role: 'agent',
        content: 'Hello! Welcome to our customer support chat. How can I help you today?',
        timestamp: Date.now()
      }
      setChatMessages([welcomeMessage])
    } else if (useSampleData) {
      const sampleMessages: ChatMessage[] = [
        { id: 'sample-1', role: 'agent', content: 'Hello! Welcome to our customer support chat. How can I help you today?', timestamp: Date.now() },
        { id: 'sample-2', role: 'user', content: 'What is your return policy?', timestamp: Date.now() + 1000 },
        { id: 'sample-3', role: 'agent', content: 'Our return policy allows returns within 30 days of purchase. Items must be unused and in original packaging. Please contact our support team to initiate a return.', confidence: 'High', sources: 'Return policy document', timestamp: Date.now() + 2000 }
      ]
      setChatMessages(sampleMessages)
    }
  }

  const handleStartVoice = () => {
    setCurrentView('voice')
    if (!useSampleData) {
      startVoiceCall()
    } else {
      setVoiceState('listening')
      const sampleTranscripts: VoiceTranscript[] = [
        { role: 'agent', text: 'Hello, thank you for calling customer support. How may I assist you today?', timestamp: Date.now() },
        { role: 'user', text: 'I have a question about my account', timestamp: Date.now() + 1000 }
      ]
      setVoiceTranscripts(sampleTranscripts)
    }
  }

  // Render Landing View
  const renderLanding = () => (
    <div className="min-h-screen p-6 md:p-12" style={{
      background: 'linear-gradient(135deg, hsl(160 40% 94%) 0%, hsl(180 35% 93%) 30%, hsl(160 35% 95%) 60%, hsl(140 40% 94%) 100%)'
    }}>
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="flex items-center justify-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-[0.875rem] bg-primary flex items-center justify-center">
              <FiMessageCircle className="text-white text-2xl" />
            </div>
            <h1 className="text-4xl font-serif font-bold text-foreground tracking-tight">Customer Support</h1>
          </div>
          <p className="text-muted-foreground text-lg leading-relaxed">Choose your preferred way to connect with us</p>
        </div>

        {/* Sample Data Toggle */}
        <div className="flex justify-end mb-8">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-foreground">Sample Data</span>
            <button
              onClick={() => setUseSampleData(!useSampleData)}
              className={`w-12 h-6 rounded-full transition-all duration-300 ${useSampleData ? 'bg-primary' : 'bg-muted'}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-300 ${useSampleData ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>
        </div>

        {/* Channel Cards */}
        <div className="grid md:grid-cols-2 gap-8 mb-12">
          {/* Chat Card */}
          <Card className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem]">
            <CardHeader className="p-8">
              <div className="flex items-start justify-between mb-4">
                <div className="w-16 h-16 rounded-[0.875rem] bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center">
                  <FiMessageCircle className="text-white text-3xl" />
                </div>
                <Badge className="bg-emerald-100 text-emerald-700 border-0">Online</Badge>
              </div>
              <CardTitle className="text-2xl font-serif font-semibold text-foreground mb-2">Chat with Us</CardTitle>
              <p className="text-muted-foreground leading-relaxed">Get instant text-based support from our AI assistant. Perfect for detailed questions and documentation.</p>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              <Button onClick={handleStartChat} className="w-full bg-primary hover:bg-primary/90 text-primary-foreground rounded-[0.875rem] h-12 font-medium transition-all duration-300 hover:scale-105">
                Start Chat
              </Button>
            </CardContent>
          </Card>

          {/* Voice Card */}
          <Card className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem]">
            <CardHeader className="p-8">
              <div className="flex items-start justify-between mb-4">
                <div className="w-16 h-16 rounded-[0.875rem] bg-gradient-to-br from-accent to-accent/80 flex items-center justify-center">
                  <FiPhone className="text-accent-foreground text-3xl" />
                </div>
                <Badge className="bg-emerald-100 text-emerald-700 border-0">Online</Badge>
              </div>
              <CardTitle className="text-2xl font-serif font-semibold text-foreground mb-2">Call Us</CardTitle>
              <p className="text-muted-foreground leading-relaxed">Speak directly with our AI voice assistant for a natural conversation experience.</p>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              <Button onClick={handleStartVoice} className="w-full bg-accent hover:bg-accent/90 text-accent-foreground rounded-[0.875rem] h-12 font-medium transition-all duration-300 hover:scale-105">
                Start Call
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Knowledge Base Section */}
        <Card className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem] mb-8">
          <CardHeader className="p-8 cursor-pointer" onClick={() => setShowKnowledgeBase(!showKnowledgeBase)}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FiUpload className="text-primary text-xl" />
                <CardTitle className="text-xl font-serif font-semibold text-foreground">Knowledge Base</CardTitle>
              </div>
              {showKnowledgeBase ? <FiChevronUp className="text-muted-foreground" /> : <FiChevronDown className="text-muted-foreground" />}
            </div>
          </CardHeader>
          {showKnowledgeBase && (
            <CardContent className="p-8 pt-0 space-y-6">
              <p className="text-sm text-muted-foreground leading-relaxed">Upload documents to enhance the knowledge base for both chat and voice support.</p>

              <div className="flex items-center gap-4">
                <Input
                  type="file"
                  accept=".pdf,.txt,.doc,.docx"
                  onChange={handleFileUpload}
                  disabled={uploadingFile}
                  className="rounded-[0.875rem] border-border"
                />
                <Button disabled={uploadingFile} className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-[0.875rem] whitespace-nowrap">
                  {uploadingFile ? 'Uploading...' : 'Upload'}
                </Button>
              </div>

              {uploadError && (
                <div className="p-4 bg-destructive/10 text-destructive rounded-[0.875rem] text-sm">
                  {uploadError}
                </div>
              )}

              {uploadSuccess && (
                <div className="p-4 bg-emerald-50 text-emerald-700 rounded-[0.875rem] text-sm">
                  {uploadSuccess}
                </div>
              )}

              {loadingDocs ? (
                <div className="text-center py-8 text-muted-foreground">Loading documents...</div>
              ) : documents.length > 0 ? (
                <div className="space-y-2">
                  {documents.map((doc) => (
                    <div key={doc?.id ?? Math.random()} className="flex items-center justify-between p-4 bg-card rounded-[0.875rem] border border-border">
                      <div className="flex items-center gap-3">
                        <FiFile className="text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground">{doc?.name ?? 'Unnamed document'}</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteDocument(doc?.id)}
                        className="text-destructive hover:text-destructive hover:bg-destructive/10 rounded-[0.875rem]"
                      >
                        <FiTrash2 />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground text-sm">No documents uploaded yet</div>
              )}
            </CardContent>
          )}
        </Card>

        {/* History Button */}
        <div className="text-center">
          <Button
            variant="outline"
            onClick={() => setShowHistory(true)}
            className="rounded-[0.875rem] border-border hover:bg-card"
          >
            <FiClock className="mr-2" />
            View Conversation History
          </Button>
        </div>
      </div>
    </div>
  )

  // Render Chat View
  const renderChat = () => (
    <div className="min-h-screen flex flex-col" style={{
      background: 'linear-gradient(135deg, hsl(160 40% 94%) 0%, hsl(180 35% 93%) 30%, hsl(160 35% 95%) 60%, hsl(140 40% 94%) 100%)'
    }}>
      {/* Chat Header */}
      <div className="backdrop-blur-[16px] bg-white/75 border-b border-white/18 shadow-lg p-6">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" onClick={handleEndChat} className="rounded-[0.875rem]">
              <FiChevronLeft className="text-xl" />
            </Button>
            <FiMessageCircle className="text-primary text-2xl" />
            <h2 className="text-xl font-serif font-semibold text-foreground">Chat Support</h2>
            <Badge className="bg-emerald-100 text-emerald-700 border-0">Online</Badge>
          </div>
          <Button variant="ghost" onClick={handleEndChat} className="rounded-[0.875rem] text-muted-foreground">
            <FiX className="text-xl" />
          </Button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-hidden">
        <ScrollArea className="h-full">
          <div ref={chatScrollRef} className="max-w-4xl mx-auto p-6 space-y-6">
            {chatMessages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] ${msg.role === 'user' ? '' : 'flex gap-3'}`}>
                  {msg.role === 'agent' && (
                    <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
                      <FiMessageCircle className="text-white" />
                    </div>
                  )}
                  <div>
                    <div className={`p-4 rounded-[0.875rem] ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : 'backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg text-foreground'
                    }`}>
                      {msg.role === 'agent' && msg.content.length > 100 ? renderMarkdown(msg.content) : (
                        <p className="text-sm leading-relaxed">{msg.content}</p>
                      )}
                    </div>
                    {msg.role === 'agent' && (msg.confidence || msg.sources) && (
                      <div className="mt-2 space-y-1 px-2">
                        {msg.confidence && (
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary" className="text-xs rounded-[0.875rem]">
                              Confidence: {msg.confidence}
                            </Badge>
                          </div>
                        )}
                        {msg.sources && (
                          <p className="text-xs text-muted-foreground">Sources: {msg.sources}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="flex justify-start">
                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center">
                    <FiMessageCircle className="text-white" />
                  </div>
                  <div className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem] p-4">
                    <div className="flex gap-2">
                      <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Input Area */}
      <div className="backdrop-blur-[16px] bg-white/75 border-t border-white/18 shadow-lg p-6">
        <div className="max-w-4xl mx-auto">
          <div className="flex gap-3">
            <Input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSendChat()}
              placeholder="Type your question..."
              disabled={chatLoading}
              className="flex-1 rounded-[0.875rem] border-border bg-background"
            />
            <Button onClick={handleSendChat} disabled={chatLoading || !chatInput.trim()} className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-[0.875rem] px-6">
              <FiSend />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )

  // Render Voice View
  const renderVoice = () => (
    <div className="min-h-screen flex flex-col items-center justify-center p-6" style={{
      background: 'linear-gradient(135deg, hsl(160 40% 94%) 0%, hsl(180 35% 93%) 30%, hsl(160 35% 95%) 60%, hsl(140 40% 94%) 100%)'
    }}>
      <div className="w-full max-w-2xl">
        {/* Voice Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-3 mb-4">
            <FiPhone className="text-accent text-3xl" />
            <h2 className="text-2xl font-serif font-semibold text-foreground">Voice Support</h2>
          </div>
          <Badge className={`${
            voiceState === 'listening' ? 'bg-emerald-100 text-emerald-700' :
            voiceState === 'processing' ? 'bg-amber-100 text-amber-700' :
            voiceState === 'speaking' ? 'bg-blue-100 text-blue-700' :
            'bg-gray-100 text-gray-700'
          } border-0`}>
            {voiceState === 'connecting' ? 'Connecting...' :
             voiceState === 'listening' ? 'Listening' :
             voiceState === 'processing' ? 'Processing' :
             voiceState === 'speaking' ? 'Speaking' :
             'Call Ended'}
          </Badge>
        </div>

        {/* Voice Visualization */}
        <Card className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem] mb-8">
          <CardContent className="p-12">
            <div className="flex flex-col items-center justify-center">
              <div className={`w-32 h-32 rounded-full flex items-center justify-center mb-6 transition-all duration-300 ${
                voiceState === 'listening' ? 'bg-emerald-500 animate-pulse' :
                voiceState === 'processing' ? 'bg-amber-500 animate-pulse' :
                voiceState === 'speaking' ? 'bg-blue-500 animate-pulse' :
                'bg-gray-400'
              }`}>
                <FiPhone className="text-white text-5xl" />
              </div>
              <p className="text-xl font-medium text-foreground">
                {voiceState === 'connecting' ? 'Connecting to support...' :
                 voiceState === 'listening' ? 'Listening to you...' :
                 voiceState === 'processing' ? 'Processing your request...' :
                 voiceState === 'speaking' ? 'Agent is speaking...' :
                 'Call ended'}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Transcript Panel */}
        <Card className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem] mb-8">
          <CardHeader className="p-6 cursor-pointer" onClick={() => setShowTranscript(!showTranscript)}>
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg font-serif font-semibold text-foreground">Transcript</CardTitle>
              {showTranscript ? <FiChevronUp className="text-muted-foreground" /> : <FiChevronDown className="text-muted-foreground" />}
            </div>
          </CardHeader>
          {showTranscript && (
            <CardContent className="p-6 pt-0">
              <ScrollArea className="h-64">
                <div className="space-y-4">
                  {voiceTranscripts.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">No transcript yet...</p>
                  ) : (
                    voiceTranscripts.map((transcript, idx) => (
                      <div key={idx} className={`p-3 rounded-[0.875rem] ${
                        transcript.role === 'user' ? 'bg-primary/10' : 'bg-accent/10'
                      }`}>
                        <p className="text-xs font-semibold text-foreground mb-1">
                          {transcript.role === 'user' ? 'You' : 'Agent'}
                        </p>
                        <p className="text-sm text-foreground">{transcript.text}</p>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </CardContent>
          )}
        </Card>

        {/* Controls */}
        <div className="flex gap-4 justify-center">
          {voiceState !== 'ended' && voiceState !== 'idle' && (
            <Button
              onClick={toggleMute}
              variant="outline"
              className={`rounded-[0.875rem] border-border ${isMuted ? 'bg-destructive/10 text-destructive' : ''}`}
            >
              {isMuted ? <FiMicOff className="mr-2" /> : <FiMic className="mr-2" />}
              {isMuted ? 'Unmute' : 'Mute'}
            </Button>
          )}
          <Button
            onClick={endVoiceCall}
            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-[0.875rem] px-8"
          >
            <FiX className="mr-2" />
            End Call
          </Button>
        </div>
      </div>
    </div>
  )

  // Render History Modal
  const renderHistory = () => {
    if (!showHistory) return null

    const filteredConvs = conversations.filter(conv =>
      historyFilter === 'all' || conv.channel === historyFilter
    )

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(0,0,0,0.5)' }}>
        <Card className="w-full max-w-4xl max-h-[90vh] backdrop-blur-[16px] bg-white/95 border border-white/18 shadow-2xl rounded-[0.875rem]">
          <CardHeader className="p-8 border-b border-border">
            <div className="flex items-center justify-between">
              <CardTitle className="text-2xl font-serif font-semibold text-foreground">Conversation History</CardTitle>
              <Button variant="ghost" onClick={() => setShowHistory(false)} className="rounded-[0.875rem]">
                <FiX className="text-xl" />
              </Button>
            </div>
            <div className="flex gap-2 mt-4">
              <Button
                variant={historyFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setHistoryFilter('all')}
                className="rounded-[0.875rem]"
              >
                All
              </Button>
              <Button
                variant={historyFilter === 'chat' ? 'default' : 'outline'}
                onClick={() => setHistoryFilter('chat')}
                className="rounded-[0.875rem]"
              >
                <FiMessageSquare className="mr-2" />
                Chat
              </Button>
              <Button
                variant={historyFilter === 'voice' ? 'default' : 'outline'}
                onClick={() => setHistoryFilter('voice')}
                className="rounded-[0.875rem]"
              >
                <FiPhone className="mr-2" />
                Voice
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <ScrollArea className="h-[60vh]">
              <div className="p-8 space-y-4">
                {filteredConvs.length === 0 ? (
                  <p className="text-center text-muted-foreground py-12">No conversations yet</p>
                ) : (
                  filteredConvs.map((conv) => {
                    const firstMsg = Array.isArray(conv.messages) && conv.messages.length > 0 ? conv.messages[0] : null
                    const preview = firstMsg ? ('content' in firstMsg ? firstMsg.content : 'text' in firstMsg ? firstMsg.text : '') : ''
                    const isExpanded = expandedConvId === conv.id

                    return (
                      <Card key={conv.id} className="backdrop-blur-[16px] bg-white/75 border border-white/18 shadow-lg rounded-[0.875rem]">
                        <CardHeader className="p-6 cursor-pointer" onClick={() => setExpandedConvId(isExpanded ? null : conv.id)}>
                          <div className="flex items-start justify-between">
                            <div className="flex items-start gap-3 flex-1">
                              {conv.channel === 'chat' ? (
                                <FiMessageSquare className="text-primary text-xl mt-1" />
                              ) : (
                                <FiPhone className="text-accent text-xl mt-1" />
                              )}
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-2">
                                  <Badge variant="secondary" className="rounded-[0.875rem]">
                                    {conv.channel === 'chat' ? 'Chat' : 'Voice'}
                                  </Badge>
                                  <span className="text-xs text-muted-foreground">
                                    {new Date(conv.timestamp).toLocaleString()}
                                  </span>
                                </div>
                                <p className="text-sm text-foreground line-clamp-2">{preview}</p>
                                {conv.duration && (
                                  <p className="text-xs text-muted-foreground mt-1">Duration: {Math.floor(conv.duration / 60)}m {conv.duration % 60}s</p>
                                )}
                              </div>
                            </div>
                            {isExpanded ? <FiChevronUp className="text-muted-foreground" /> : <FiChevronDown className="text-muted-foreground" />}
                          </div>
                        </CardHeader>
                        {isExpanded && (
                          <CardContent className="p-6 pt-0 border-t border-border">
                            <div className="space-y-3 max-h-96 overflow-y-auto">
                              {Array.isArray(conv.messages) && conv.messages.map((msg: any, idx: number) => (
                                <div key={idx} className={`p-3 rounded-[0.875rem] ${
                                  ('role' in msg && msg.role === 'user') || ('role' in msg && msg.role === 'user')
                                    ? 'bg-primary/10 ml-8'
                                    : 'bg-accent/10 mr-8'
                                }`}>
                                  <p className="text-xs font-semibold text-foreground mb-1">
                                    {('role' in msg && msg.role === 'user') ? 'You' : 'Agent'}
                                  </p>
                                  <p className="text-sm text-foreground">
                                    {'content' in msg ? msg.content : 'text' in msg ? msg.text : ''}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </CardContent>
                        )}
                      </Card>
                    )
                  })
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <>
      {currentView === 'landing' && renderLanding()}
      {currentView === 'chat' && renderChat()}
      {currentView === 'voice' && renderVoice()}
      {renderHistory()}
    </>
  )
}
