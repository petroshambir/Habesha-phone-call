// const User = require('../Models/User.js');
// const twilio = require('twilio');

// const accountSid = process.env.TWILIO_ACCOUNT_SID;
// const authToken = process.env.TWILIO_AUTH_TOKEN;
// const twilioFromNumber = process.env.TWILIO_PHONE_NUMBER || '+17374231506';

// function getTwilioClient() {
//     if (!accountSid || !authToken) throw new Error('Twilio credentials are missing from environment variables.');
//     return twilio(accountSid, authToken);
// }

// exports.makeCall = async (req, res) => {
//     const { fromNumber, toNumber } = req.body;
//     if (!fromNumber || !toNumber) return res.status(400).json({ success: false, msg: 'fromNumber and toNumber are required.' });
//     try {
//         const user = await User.findOne({ phoneNumber: fromNumber });
//         if (!user || user.minutes === '00:00' || String(user.minutes).startsWith('-')) {
//             return res.status(400).json({ success: false, msg: 'እኹል ደቂቕ የብልካን በጃካ ካርድ ዓድግ!' });
//         }
//         const client = getTwilioClient();
//         const call = await client.calls.create({
//             url: 'https://habesha-phone-call-4.onrender.com/api/auth/voice',
//             to: toNumber,
//             from: twilioFromNumber,
//             timeout: 30,
//             statusCallback: 'https://habesha-phone-call-4.onrender.com/api/auth/call-status',
//             statusCallbackEvent: ['completed'],
//             statusCallbackMethod: 'POST'
//         });
//         return res.json({ success: true, callSid: call.sid });
//     } catch (err) {
//         console.error('Twilio Call Error:', err);
//         return res.status(500).json({ success: false, msg: 'ምድዋል ኣይተኻእለን፣ በጃካ ደጊምካ ፈትን' });
//     }
// };

// exports.callStatus = (req, res) => {
//     const { CallStatus, CallSid } = req.body;
//     console.log(`Call SID: ${CallSid} | Current Status: ${CallStatus}`);
//     return res.sendStatus(200);
// };

// exports.hangupCall = async (req, res) => {
//     const { callSid } = req.body;
//     if (!callSid) return res.status(400).json({ success: false, msg: 'No callSid provided' });
//     try {
//         const client = getTwilioClient();
//         await client.calls(callSid).update({ status: 'completed' });
//         return res.json({ success: true, msg: 'Call hung up from Twilio side successfully' });
//     } catch (err) {
//         console.error('Twilio Hangup Error:', err);
//         return res.status(500).json({ success: false, msg: 'Failed to terminate call from server' });
//     }
// };

// // The original /voice handler was commented out. Implement it before enabling real calls.
// exports.voice = (req, res) => {
//     return res.status(501).type('text/plain').send('Twilio voice endpoint is not configured yet.');
// };


const User = require('../Models/User.js');
const net = require('net');

const AMI_HOST = process.env.AMI_HOST || '127.0.0.1';
const AMI_PORT = Number(process.env.AMI_PORT || 5038);
const AMI_USERNAME = process.env.AMI_USERNAME;
const AMI_SECRET = process.env.AMI_SECRET;

const VOICEBUY_ENDPOINT = 'voicebuy';
const OUTBOUND_CONTEXT = 'habeshatele-outbound';

function parseMinutes(value) {
    const match = /^(\d+):([0-5]\d)$/.exec(String(value || '00:00'));
    if (!match) throw new Error('Invalid user minutes format.');
    return Number(match[1]) * 60 + Number(match[2]);
}

function normalizePhoneNumber(number) {
    const cleaned = String(number || '').replace(/[^\d+]/g, '');

    if (!/^\+?\d{7,15}$/.test(cleaned)) {
        throw new Error('Invalid destination phone number.');
    }

    return cleaned.replace(/^\+/, '');
}

function sendAMIAction(action) {
    return new Promise((resolve, reject) => {
        if (!AMI_USERNAME || !AMI_SECRET) {
            return reject(new Error('Asterisk AMI credentials are missing.'));
        }

        const socket = new net.Socket();
        let buffer = '';
        let loggedIn = false;
        let actionAccepted = false;
        let completed = false;

        const actionId = `habesha-${Date.now()}-${Math.random().toString(16).slice(2)}`;

        const timer = setTimeout(() => {
            finish(new Error('Asterisk AMI OriginateResponse timed out.'));
        }, 45000);

        function finish(error, response) {
            if (completed) return;

            completed = true;
            clearTimeout(timer);
            socket.destroy();

            if (error) reject(error);
            else resolve(response);
        }

        socket.on('connect', () => {
            socket.write(
                `Action: Login\r\n` +
                `Username: ${AMI_USERNAME}\r\n` +
                `Secret: ${AMI_SECRET}\r\n` +
                `Events: on\r\n\r\n`
            );
        });

        socket.on('data', (data) => {
            buffer += data.toString();

            let separator;

            while ((separator = buffer.indexOf('\r\n\r\n')) !== -1) {
                const message = buffer.slice(0, separator);
                buffer = buffer.slice(separator + 4);

                if (!loggedIn) {
                    if (/Response:\s*Success/i.test(message)) {
                        loggedIn = true;

                        const actionMessage = [
                            ...Object.entries(action).map(
                                ([key, value]) => `${key}: ${value}`
                            ),
                            `ActionID: ${actionId}`,
                            '',
                            ''
                        ].join('\r\n');

                        socket.write(actionMessage);
                    } else if (/Response:\s*Error/i.test(message)) {
                        finish(new Error('Asterisk AMI login failed.'));
                    }

                    continue;
                }

                const messageActionId = message.match(
                    /^ActionID:\s*(.+)$/im
                );

                if (!messageActionId || messageActionId[1].trim() !== actionId) {
                    continue;
                }

                if (/Event:\s*OriginateResponse/i.test(message)) {
                    if (/Response:\s*Success/i.test(message)) {
                        if (!/Uniqueid:\s*[^\r\n]+/i.test(message)) {
                            finish(new Error('OriginateResponse has no Uniqueid.'));
                        } else {
                            finish(null, message);
                        }
                    } else {
                        finish(new Error(
                            'Asterisk call originate failed: ' + message
                        ));
                    }

                    continue;
                }

                if (/Response:\s*Error/i.test(message)) {
                    finish(new Error('Asterisk AMI Originate action failed.'));
                    continue;
                }

                if (/Response:\s*Success/i.test(message)) {
                    actionAccepted = true;
                }
            }
        });

        socket.on('error', (error) => {
            finish(error);
        });

        socket.on('close', () => {
            if (!completed) {
                finish(new Error(
                    actionAccepted
                        ? 'AMI connection closed before OriginateResponse.'
                        : 'Asterisk AMI connection closed.'
                ));
            }
        });

        socket.connect(AMI_PORT, AMI_HOST);
    });
}

exports.makeCall = async (req, res) => {
    const { fromNumber, toNumber } = req.body;

    if (!fromNumber || !toNumber) {
        return res.status(400).json({
            success: false,
            msg: 'fromNumber and toNumber are required.'
        });
    }

    try {
        const user = await User.findOne({ phoneNumber: fromNumber });

        if (!user || parseMinutes(user.minutes) <= 0) {
            return res.status(400).json({
                success: false,
                msg: 'እኹል ደቂቕ የብልካን በጃካ ካርድ ዓድግ!'
            });
        }

        const destination = normalizePhoneNumber(toNumber);

        const result = await sendAMIAction({
            Action: 'Originate',
            Channel: `PJSIP/${destination}@${VOICEBUY_ENDPOINT}`,
            Context: OUTBOUND_CONTEXT,
            Exten: destination,
            Priority: 1,
            Timeout: 30000,
            Async: 'true',
            CallerID: `"HabeshaTele" <${fromNumber}>`,
            Variable: `HABESHATELE_USER_ID=${user._id}`
        });

        const uniqueIdMatch = result.match(/Uniqueid:\s*([^\r\n]+)/i);

        if (!uniqueIdMatch) {
            console.error('AMI Originate response:', result);

            return res.status(502).json({
                success: false,
                msg: 'Asterisk did not return a call ID.'
            });
        }

        return res.json({
            success: true,
            callSid: uniqueIdMatch[1],
            status: 'initiated'
        });

    } catch (err) {
        console.error('Asterisk Call Error:', err.message);

        return res.status(500).json({
            success: false,
            msg: 'ምድዋል ኣይተኻእለን፣ በጃካ ደጊምካ ፈትን'
        });
    }
};

exports.callStatus = (req, res) => {
    console.log('Asterisk call status:', req.body);
    return res.sendStatus(200);
};

exports.hangupCall = async (req, res) => {
    const { callSid } = req.body;

    if (!callSid) {
        return res.status(400).json({
            success: false,
            msg: 'No callSid provided'
        });
    }

    try {
        const result = await sendAMIAction({
            Action: 'Command',
            Command: 'core show channels concise'
        });

        const channelLine = result
            .split(/\r?\n/)
            .find(line => line.includes(callSid));

        if (!channelLine) {
            return res.status(404).json({
                success: false,
                msg: 'Call channel not found or already ended.'
            });
        }

        const channel = channelLine.split('!')[0];

        const hangupResult = await sendAMIAction({
            Action: 'Hangup',
            Channel: channel
        });

        return res.json({
            success: true,
            msg: 'Call hangup request sent successfully.'
        });

    } catch (err) {
        console.error('Asterisk Hangup Error:', err.message);

        return res.status(500).json({
            success: false,
            msg: 'Failed to terminate call from server.'
        });
    }
};

exports.voice = (req, res) => {
    return res.status(501)
        .type('text/plain')
        .send('VoiceBuy calls are handled by Asterisk.');
};
