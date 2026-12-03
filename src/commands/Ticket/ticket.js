Replace your ticket command file with this version. It adds **Support**, **UGC**, **Art**, and **AP** buttons.

**Important:** this updates the panel’s buttons, but each button needs a matching interaction-handler update to work. Your current handler may only recognise the old `create_ticket` ID, so send me that handler next and I can update it too.

```js
import { getColor } from '../../config/bot.js';
import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
} from 'discord.js';

import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import {
    handleInteractionError,
    replyUserError,
    ErrorTypes,
} from '../../utils/errorHandler.js';

import ticketConfig from './modules/ticket_dashboard.js';

export default {
    data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription("Manages the server's ticket system.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)

        .addSubcommand((subcommand) =>
            subcommand
                .setName('setup')
                .setDescription('Sets up the ticket creation panel.')
                .addChannelOption((option) =>
                    option
                        .setName('panel_channel')
                        .setDescription('The channel where the ticket panel will be sent.')
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )
                .addStringOption((option) =>
                    option
                        .setName('panel_message')
                        .setDescription('The main message shown on the ticket panel.')
                        .setRequired(true),
                )
                .addChannelOption((option) =>
                    option
                        .setName('category')
                        .setDescription('Category for new tickets (optional).')
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addChannelOption((option) =>
                    option
                        .setName('closed_category')
                        .setDescription('Category for closed tickets (optional).')
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addRoleOption((option) =>
                    option
                        .setName('staff_role')
                        .setDescription('Role that can access tickets (optional).')
                        .setRequired(false),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('max_tickets_per_user')
                        .setDescription('Maximum tickets a user can create.')
                        .setMinValue(1)
                        .setMaxValue(10)
                        .setRequired(false),
                )
                .addBooleanOption((option) =>
                    option
                        .setName('dm_on_close')
                        .setDescription('Send the user a DM when their ticket is closed.')
                        .setRequired(false),
                ),
        )

        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the interactive ticket system dashboard.'),
        ),

    category: 'ticket',

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });

        if (!deferred) {
            return;
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            logger.warn('Ticket command permission denied', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'ticket',
            });

            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'You need the `Manage Channels` permission for this action.',
            });
        }

        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'dashboard') {
            return ticketConfig.execute(interaction, config, client);
        }

        if (subcommand !== 'setup') {
            return;
        }

        try {
            const existingConfig = await getGuildConfig(client, interaction.guildId);

            if (existingConfig?.ticketPanelChannelId) {
                return replyUserError(interaction, {
                    type: ErrorTypes.UNKNOWN,
                    message:
                        `This server already has a ticket system set up ` +
                        `(panel in <#${existingConfig.ticketPanelChannelId}>).\n\n` +
                        'Use `/ticket dashboard` to edit it, or select **Delete System** ' +
                        'from the dashboard to remove it and start fresh.',
                });
            }

            const panelChannel = interaction.options.getChannel('panel_channel');
            const categoryChannel = interaction.options.getChannel('category');
            const closedCategoryChannel =
                interaction.options.getChannel('closed_category');
            const staffRole = interaction.options.getRole('staff_role');

            const panelMessage =
                interaction.options.getString('panel_message') ??
                'Click a button below to create a ticket.';

            const maxTicketsPerUser =
                interaction.options.getInteger('max_tickets_per_user') ?? 3;

            const dmOnClose =
                interaction.options.getBoolean('dm_on_close') ?? true;

            const setupEmbed = createEmbed({
                description: panelMessage,
                color: getColor('info'),
            });

            const ticketButtons = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('create_ticket:support')
                    .setLabel('Support')
                    .setStyle(ButtonStyle.Primary),

                new ButtonBuilder()
                    .setCustomId('create_ticket:ugc')
                    .setLabel('UGC')
                    .setStyle(ButtonStyle.Secondary),

                new ButtonBuilder()
                    .setCustomId('create_ticket:art')
                    .setLabel('Art')
                    .setStyle(ButtonStyle.Success),

                new ButtonBuilder()
                    .setCustomId('create_ticket:ap')
                    .setLabel('AP')
                    .setStyle(ButtonStyle.Primary),
            );

            const sentPanel = await panelChannel.send({
                embeds: [setupEmbed],
                components: [ticketButtons],
            });

            if (client.db && interaction.guildId) {
                const currentConfig = existingConfig ?? {};

                currentConfig.ticketCategoryId = categoryChannel?.id ?? null;
                currentConfig.ticketClosedCategoryId = closedCategoryChannel?.id ?? null;
                currentConfig.ticketStaffRoleId = staffRole?.id ?? null;
                currentConfig.ticketPanelChannelId = panelChannel.id;
                currentConfig.ticketPanelMessageId = sentPanel.id;
                currentConfig.ticketPanelMessage = panelMessage;
                currentConfig.ticketButtonLabels = ['Support', 'UGC', 'Art', 'AP'];
                currentConfig.maxTicketsPerUser = maxTicketsPerUser;
                currentConfig.dmOnClose = dmOnClose;

                await setGuildConfig(client, interaction.guildId, currentConfig);

                logger.info('Ticket configuration saved', {
                    guildId: interaction.guildId,
                    categoryId: categoryChannel?.id,
                    closedCategoryId: closedCategoryChannel?.id,
                    staffRoleId: staffRole?.id,
                    maxTickets: maxTicketsPerUser,
                    dmOnClose,
                });
            } else {
                logger.error(
                    'Ticket panel was sent, but its configuration was not saved: database unavailable.',
                    { guildId: interaction.guildId },
                );
            }

            let successMessage =
                `The ticket creation panel has been sent to ${panelChannel}.`;

            successMessage += categoryChannel
                ? `\nNew tickets will be created in **${categoryChannel.name}**.`
                : '\nNew tickets will be created in a new "Tickets" category.';

            if (closedCategoryChannel) {
                successMessage +=
                    `\nClosed tickets will be moved to **${closedCategoryChannel.name}**.`;
            }

            if (staffRole) {
                successMessage += `\n**${staffRole.name}** will have access to tickets.`;
            }

            successMessage +=
                `\n\n**Buttons:** Support, UGC, Art, AP` +
                `\n**Max tickets per user:** ${maxTicketsPerUser}` +
                `\n**DM on close:** ${dmOnClose ? 'Enabled' : 'Disabled'}`;

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed('Ticket Panel Set Up', successMessage)],
            });

            logger.info('Ticket panel setup completed', {
                userId: interaction.user.id,
                userTag: interaction.user.tag,
                guildId: interaction.guildId,
                panelChannelId: panelChannel.id,
                categoryId: categoryChannel?.id,
                closedCategoryId: closedCategoryChannel?.id,
                staffRoleId: staffRole?.id,
                maxTickets: maxTicketsPerUser,
                dmOnClose,
                commandName: 'ticket_setup',
            });
        } catch (error) {
            logger.error('Ticket setup error', {
                error: error.message,
                stack: error.stack,
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'ticket_setup',
            });

            if (interaction.deferred || interaction.replied) {
                await replyUserError(interaction, {
                    type: ErrorTypes.UNKNOWN,
                    message:
                        "Could not send the ticket panel or save its configuration. " +
                        "Check the bot's permissions in the chosen channel and the database connection.",
                }).catch((replyError) => {
                    logger.error('Failed to send ticket setup error reply', {
                        error: replyError.message,
                        guildId: interaction.guildId,
                    });
                });
            } else {
                await handleInteractionError(interaction, error, {
                    commandName: 'ticket_setup',
                    source: 'ticket_setup_command',
                });
            }
        }
    },
};
```

Because your setup command refuses to create a second panel when one is already configured, the panel already posted in Discord won’t change automatically. You’ll need to update or remove that existing panel through your dashboard before running setup again. Also, the four buttons won’t create tickets by type until the interaction handler recognises their custom IDs.
