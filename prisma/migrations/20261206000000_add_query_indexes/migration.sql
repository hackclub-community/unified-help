-- CreateIndex
CREATE INDEX "Ticket_programId_idx" ON "Ticket"("programId");

-- CreateIndex
CREATE INDEX "Ticket_dateCreated_idx" ON "Ticket"("dateCreated");

-- CreateIndex
CREATE INDEX "Ticket_status_idx" ON "Ticket"("status");

-- CreateIndex
CREATE INDEX "Ticket_slackUserId_idx" ON "Ticket"("slackUserId");

-- CreateIndex
CREATE INDEX "Ticket_resolverId_idx" ON "Ticket"("resolverId");

-- CreateIndex
CREATE INDEX "Ticket_firstResponseUserId_idx" ON "Ticket"("firstResponseUserId");

-- CreateIndex
CREATE INDEX "Reply_ticketId_idx" ON "Reply"("ticketId");

-- CreateIndex
CREATE INDEX "Reply_slackUserId_idx" ON "Reply"("slackUserId");

-- CreateIndex
CREATE INDEX "Reply_dateCreated_idx" ON "Reply"("dateCreated");

-- CreateIndex
CREATE INDEX "INote_ticketId_idx" ON "INote"("ticketId");

